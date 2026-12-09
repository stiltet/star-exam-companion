// pnpm progress:fetch [exam]
//
// Reads the owner's real progress on every exam's Google Skills learning path (the address in the exam's exam.json) and writes one
// private JSON file per exam, outside the repository. With no argument it covers every exam on the server that names a learning path;
// `pnpm progress:fetch <exam>` limits it to one. Headless, no AI, read-only: it opens the account page (to confirm who is signed
// in), each exam's path page, and the course page of each course on that path (its address is read from the path page's own structured
// data), which lists every unit and the quiz with a done tick. It never opens a lesson, quiz or lab page, because Google counts an
// opened lesson as completed.
//
// The progress profile is its own and holds only the account chosen in `pnpm progress:login`. When no signed-in account can be confirmed,
// the command stops with one line and writes nothing; no path page is even opened.
import { randomUUID } from "node:crypto"
import { rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { CardsProblem, accountRefusal, buildProgressFile, courseIds, quizTargets, scoreFromText, toActivities, toUnits, viewsDisagree, type RawCard } from "../vendors/google/progress/progress-cards.ts"
import { progressExams, type ProgressExam } from "../vendors/google/progress/progress-exams.ts"
import { ensurePrivateFolder } from "../vendors/google/progress/progress-session.ts"
import { loadExam, repoRoot } from "../lib/exam.ts"
import { readScores, scoresFile } from "../lib/load.ts"
import { courseBundle } from "../vendors/google/reading/reading-provider.ts"
import { reading } from "../lib/reading.ts"
import { planVideoMarks, toCourseReading, type FetchedCourse } from "../vendors/google/progress/read-marks-plan.ts"
import { saveVideoMarks } from "../vendors/google/progress/read-marks-save.ts"
import { SITE, signedInAs } from "./reading-browser.mts"
import { insideCheckout, openProgressBrowser, progressCardsWaitMs, progressOutFolder, wrongProfileReason } from "./progress-browser.mts"
import type { Page } from "@playwright/test"

// Inside the browser section a stop is thrown, so the finally block still closes Chrome.
class StopRun extends Error {}

function stop(reason: string, code = 1): never {
  console.error(`✖ ${reason}`)
  process.exit(code)
}

// A folder that sits inside any repository checkout, links resolved, is refused: this is private data.
function assertOutsideRepository(folder: string): void {
  if (insideCheckout(folder)) stop("PROGRESS_OUT_DIR is inside a git repository. The progress files must stay outside it.")
}

async function readCards(page: Page): Promise<RawCard[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll("ql-activity-card")].map((card) => ({
      name: card.getAttribute("name") ?? "",
      type: card.getAttribute("type") ?? "",
      completed: card.hasAttribute("completed"),
      progress: card.getAttribute("progress"),
      path: card.getAttribute("path"),
    })),
  )
}

// The path page's structured data (JSON-LD blocks), parsed; a block that is not JSON is left out.
async function readStructuredData(page: Page): Promise<unknown[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((script) => {
      try {
        return [JSON.parse(script.textContent ?? "")]
      } catch {
        // A block that is not JSON holds no course address.
        return []
      }
    }),
  )
}

// A course page fills in after it loads: the cards are read once their number has stopped changing for two reads, 100 ms apart.
async function readSettledCards(page: Page, waitMs: number): Promise<RawCard[]> {
  await page.waitForSelector("ql-activity-card", { state: "attached", timeout: waitMs })
  let cards = await readCards(page)
  let steady = 0
  for (let attempt = 0; attempt < 100; attempt += 1) {
    await page.waitForTimeout(100)
    const again = await readCards(page)
    steady = again.length === cards.length ? steady + 1 : 0
    cards = again
    if (steady >= 2) return cards
  }
  throw new CardsProblem("The course page kept changing and could not be read.")
}

// How many course pages are read at once.
const PARALLEL_COURSES = 10

// Marks the exam's video-only Read Aloud pages as read when their unit is done on Google Skills (see lib/read-marks.ts). It adds saved
// "read" lines to the exam's scores file, with the time of this run, never touches a page already read, and never fails the exam: a
// problem is printed instead. Returns the console lines.
async function markVideoPages(examId: string, fetched: FetchedCourse[]): Promise<string[]> {
  try {
    const root = repoRoot()
    const exam = loadExam(root, examId)
    const file = scoresFile(root, examId)
    const plan = await planVideoMarks({
      examCourses: exam.courses,
      fetched,
      lines: readScores(file).lines,
      load: async (course) => {
        const loaded = await courseBundle(exam.courses.find((entry) => entry.id === course.id) as (typeof exam.courses)[number])
        return toCourseReading(loaded, (id) => (loaded.ok ? reading(loaded.bundle, id) : null))
      },
    })
    saveVideoMarks(file, plan, new Date(), randomUUID)
    return plan.map((entry) => `  read marks, course ${entry.course} ${entry.title}: ${entry.marked.length === 0 && entry.note ? entry.note : `${entry.marked.length} video ${entry.marked.length === 1 ? "page" : "pages"} marked as read${entry.note ? `; ${entry.note}` : ""}`}`)
  } catch (error) {
    return [`  read marks: not done (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`]
  }
}

const wrong = wrongProfileReason()
if (wrong) stop(wrong)
const out = progressOutFolder()
assertOutsideRepository(out)

const given = process.argv.slice(2)
if (given.length > 1 || given.some((argument) => argument.startsWith("-"))) stop("Usage: pnpm progress:fetch [exam]. It takes at most one exam and no options.", 2)
const target = given[0] ?? "all"
const found = progressExams(repoRoot())
const known = found.exams.map((exam) => exam.id)
if (target !== "all" && !known.includes(target)) stop(`Unknown exam "${target}". Exams with a learning path: ${known.join(", ") || "none"}.`, 2)
const selected: ProgressExam[] = found.exams.filter((exam) => target === "all" || exam.id === target)
if (selected.length === 0) stop("No exam names a learning path. Add a learningPath address to an exam's exam.json, or add the exam with /add-exam.", 2)

// Every step says so before it starts, so a slow one never looks stuck.
console.log("Starting Chrome…")
let started: Awaited<ReturnType<typeof openProgressBrowser>>
try {
  started = await openProgressBrowser()
} catch (error) {
  stop(`Could not start the browser: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`)
}
if ("reason" in started) stop(started.reason)
const { page, close, blocked, allowPages, addPages, openWorkers } = started.opened
let failed = 0
let stoppedEarly = false
try {
  console.log("Checking who is signed in…")
  const account = await signedInAs(page)
  const refusal = accountRefusal(account)
  if (refusal) throw new StopRun(refusal)
  // Printed to the console only, so the learner sees which account is read; it is never written to a file.
  console.log(`Signed in as ${account}`)
  for (const exam of selected) {
    blocked.length = 0
    try {
      console.log(`\n${exam.id}: reading the learning path page…`)
      allowPages([`/paths/${exam.path}`])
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
      // Each course's own page: its address comes from the path page's structured data, never from a card's link (a started course's
      // card links into a lesson). The guard is told exactly these pages, and no others, before the first one is opened.
      const ids = courseIds(await readStructuredData(page), new URL(SITE).host)
      // Only courses have a course page. A lab is one hands-on lab with no units, and its address does not lead to a course page, so it is
      // never opened (it keeps an empty units list).
      const courses = grid.activities.filter((activity) => activity.kind === "course").map((activity) => {
        const id = ids.get(activity.name)
        if (id === undefined) throw new CardsProblem(`No course page address was found for "${activity.name}"; nothing written.`)
        return { activity, id, pathname: `/paths/${exam.path}/course_templates/${id}` }
      })
      allowPages([`/paths/${exam.path}`, ...courses.map((course) => course.pathname)])
      // The courses are read in parallel tabs, each taking the next unread course, and each course is reported as soon as it is read.
      console.log(`${exam.id}: ${courses.length} courses found, reading ${Math.min(PARALLEL_COURSES, courses.length)} at a time…`)
      const workers = await openWorkers(Math.min(PARALLEL_COURSES, courses.length))
      try {
        let next = 0
        let finished = 0
        await Promise.all(workers.map(async (worker) => {
          for (let course = courses[next++]; course !== undefined; course = courses[next++]) {
            await worker.goto(`${SITE}${course.pathname}`, { waitUntil: "domcontentloaded", timeout: 60_000 })
            // A page that landed anywhere else (a redirect to the dashboard, say) holds other cards that are not this course's units.
            if (new URL(worker.url()).pathname !== course.pathname) throw new CardsProblem(`The page of "${course.activity.name}" did not open as a course page; nothing written.`)
            const cards = await readSettledCards(worker, progressCardsWaitMs())
            course.activity.units = toUnits(cards)
            // A completed quiz's score is only on its own page: exactly those pages are opened, one after another, and no other quiz.
            for (const target of quizTargets(cards, exam.path, course.id)) {
              addPages([target.open, target.landing])
              await worker.goto(`${SITE}${target.open}`, { waitUntil: "domcontentloaded", timeout: 60_000 })
              if (new URL(worker.url()).pathname !== target.landing) throw new CardsProblem(`The quiz page of "${course.activity.name}" did not open as expected; nothing written.`)
              const shown = await worker.locator("ql-quiz-header span.percentage-grade").first().textContent({ timeout: progressCardsWaitMs() })
              ;course.activity.units[target.unit].score = scoreFromText(shown ?? "")
            }
            finished += 1
            console.log(`  … ${exam.id}: read ${finished} of ${courses.length}: ${course.activity.name}`)
            if (blocked.length > 0) throw new StopRun(`The page tried to navigate away (${blocked.length} time(s)); nothing written.`)
          }
        }))
      } finally {
        await Promise.all(workers.map((worker) => worker.close().catch(() => {})))
      }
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
      // A blank line keeps each exam's block apart.
      console.log(`\n✔ ${exam.id}: ${grid.activities.length} activities read (${done} done, ${grid.skipped} other cards skipped${grid.duplicates.length > 0 ? `, duplicate names kept: ${grid.duplicates.join(", ")}` : ""}). Written to ${file}`)
      // The learner sees each activity as it was read, to check the result against the site.
      const fetchedCourses: FetchedCourse[] = courses.map((course) => ({ template: course.id, units: course.activity.units }))
      for (const activity of grid.activities) {
        console.log(`  ${String(activity.percent).padStart(3)}% ${activity.done ? "✔" : " "} ${activity.name}`)
        // A course at 0% has nothing done yet, so its units are not listed (they stay in the file).
        if (activity.percent > 0) for (const unit of activity.units) console.log(`         ${unit.done ? "✔" : " "} ${unit.name}${unit.kind === "quiz" ? " (quiz)" : ""}${unit.score === undefined ? "" : ` ${unit.score}%`}`)
      }
      // Video-only Read Aloud pages whose unit is done are marked as read, here and now, so none is marked by hand.
      for (const note of await markVideoPages(exam.id, fetchedCourses)) console.log(note)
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
if (found.skipped.length > 0 && target === "all") console.log(`Skipped, no learning path in exam.json: ${found.skipped.join(", ")}`)
// A file's fetchedAt is the last run that worked for that exam: an exam that failed keeps its earlier file.
if (stoppedEarly) console.error("✖ The run stopped before any exam was read; no file was changed.")
else if (failed > 0) console.error(`✖ ${failed} of ${selected.length} ${selected.length === 1 ? "exam" : "exams"} failed (see above); a failed exam keeps its earlier file.`)
process.exit(failed > 0 ? 1 : 0)
