// pnpm progress:fetch [exam]
//
// Reads the owner's real progress on every exam's Google Skills learning path (the address in the exam's pack.json) and writes one
// private JSON file per exam, outside the repository. With no argument it covers every exam on the server that names a learning path;
// `pnpm progress:fetch <exam>` limits it to one. Headless, no AI, read-only: it opens only the account page (to confirm who is signed
// in) and each exam's path page, never a lesson, course page, quiz or lab, because Google counts an opened lesson as completed.
//
// PROGRESS_GOOGLE_ACCOUNT (an environment variable) names the real address. When the signed-in address is not that account, or cannot be
// confirmed, the command stops with one line and writes nothing; no path page is even opened.
import { rename, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { CardsProblem, accountRefusal, buildProgressFile, toActivities, viewsDisagree, type RawCard } from "../lib/progress-cards.ts"
import { progressExams, type ProgressExam } from "../lib/progress-exams.ts"
import { ensurePrivateFolder } from "../lib/progress-session.ts"
import { repoRoot } from "../lib/pack.ts"
import { SITE, signedInAs } from "./reading-browser.mts"
import { openProgressBrowser, progressCardsWaitMs, progressOutFolder, wrongProfileReason } from "./progress-browser.mts"
import type { Page } from "@playwright/test"

// Inside the browser section a stop is thrown, so the finally block still closes Chrome.
class StopRun extends Error {}

function stop(reason: string, code = 1): never {
  console.error(`✖ ${reason}`)
  process.exit(code)
}

// A folder that sits inside any git checkout is refused: this is private data.
async function assertOutsideRepository(folder: string): Promise<void> {
  for (let current = path.resolve(folder); ; current = path.dirname(current)) {
    const inside = await stat(path.join(current, ".git")).then(() => true, () => false)
    if (inside) stop("PROGRESS_OUT_DIR is inside a git repository. The progress files must stay outside it.")
    if (path.dirname(current) === current) return
  }
}

async function readCards(page: Page): Promise<RawCard[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll("ql-activity-card")].map((card) => ({
      name: card.getAttribute("name") ?? "",
      type: card.getAttribute("type") ?? "",
      completed: card.hasAttribute("completed"),
      progress: card.getAttribute("progress"),
    })),
  )
}

const wrong = wrongProfileReason()
if (wrong) stop(wrong)
const out = progressOutFolder()
await assertOutsideRepository(out)
if (!process.env.PROGRESS_GOOGLE_ACCOUNT?.trim()) stop(accountRefusal(process.env.PROGRESS_GOOGLE_ACCOUNT, null) as string)

const given = process.argv.slice(2)
if (given.length > 1 || given.some((argument) => argument.startsWith("-"))) stop("Usage: pnpm progress:fetch [exam]. It takes at most one exam and no options.", 2)
const target = given[0] ?? "all"
const found = progressExams(repoRoot())
const known = found.exams.map((exam) => exam.id)
if (target !== "all" && !known.includes(target)) stop(`Unknown exam "${target}". Exams with a learning path: ${known.join(", ") || "none"}.`, 2)
const selected: ProgressExam[] = found.exams.filter((exam) => target === "all" || exam.id === target)
if (selected.length === 0) stop("No exam names a learning path. Add a learningPath address to an exam's pack.json, or add the exam with /add-exam.", 2)

let started: Awaited<ReturnType<typeof openProgressBrowser>>
try {
  started = await openProgressBrowser()
} catch (error) {
  stop(`Could not start the browser: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`)
}
if ("reason" in started) stop(started.reason)
const { page, close, blocked, allowPath } = started.opened
let failed = 0
let stoppedEarly = false
try {
  const refusal = accountRefusal(process.env.PROGRESS_GOOGLE_ACCOUNT, await signedInAs(page))
  if (refusal) throw new StopRun(refusal)
  for (const exam of selected) {
    blocked.length = 0
    try {
      allowPath(exam.path)
      await page.goto(`${SITE}/paths/${exam.path}`, { waitUntil: "domcontentloaded", timeout: 60_000 })
      await page.waitForSelector("ql-activity-card", { state: "attached", timeout: progressCardsWaitMs() })
      const grid = toActivities(await readCards(page))
      // The list view: the view switch only changes how the same cards look. Both reads must agree.
      await page.locator("#view-selector").getByRole("button", { name: "List" }).click({ timeout: 10_000 })
      await page.waitForFunction(() => [...document.querySelectorAll("ql-activity-card")].every((card) => card.getAttribute("viewmode") === "list"), null, { timeout: 10_000 })
      const list = toActivities(await readCards(page))
      const disagreement = viewsDisagree(grid.activities, list.activities)
      if (disagreement) throw new StopRun(disagreement)
      if (blocked.length > 0) throw new StopRun(`The page tried to navigate away (${blocked.length} time(s)); nothing written.`)
      ensurePrivateFolder(out)
      const file = path.join(out, `${exam.id}.json`)
      const temporary = `${file}.${process.pid}.tmp`
      try {
        await writeFile(temporary, `${JSON.stringify(buildProgressFile(exam.id, exam.path, grid.activities, new Date()), null, 2)}\n`, { mode: 0o600 })
        await rename(temporary, file)
      } catch (error) {
        // A half-written file holds the learner's progress: it is removed, and the exam's earlier file is left as it was.
        await rm(temporary, { force: true })
        throw error
      }
      const done = grid.activities.filter((activity) => activity.done).length
      console.log(`✔ ${exam.id}: ${grid.activities.length} activities read (${done} done, ${grid.skipped} other cards skipped${grid.duplicates.length > 0 ? `, duplicate names kept: ${grid.duplicates.join(", ")}` : ""}). Written to ${file}`)
    } catch (error) {
      failed += 1
      // A page that was sent away shows an error page instead of its cards, so the guard's report comes first.
      const reason = blocked.length > 0
        ? `The page tried to navigate away (${blocked.length} time(s)); nothing written.`
        : error instanceof CardsProblem || error instanceof StopRun
          ? error.message
          : `Could not read the path page: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`
      console.error(`✖ ${exam.id}: ${reason}`)
    }
  }
} catch (error) {
  failed += 1
  stoppedEarly = true
  console.error(`✖ ${error instanceof StopRun ? error.message : `Could not confirm the account: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`}`)
} finally {
  await close()
}
if (found.skipped.length > 0 && target === "all") console.log(`Skipped, no learning path in pack.json: ${found.skipped.join(", ")}`)
// A file's fetchedAt is the last run that worked for that exam: an exam that failed keeps its earlier file.
if (stoppedEarly) console.error("✖ The run stopped before any exam was read; no file was changed.")
else if (failed > 0) console.error(`✖ ${failed} of ${selected.length} ${selected.length === 1 ? "exam" : "exams"} failed (see above); a failed exam keeps its earlier file.`)
process.exit(failed > 0 ? 1 : 0)
