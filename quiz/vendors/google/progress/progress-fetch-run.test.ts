import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { createServer as createNetServer, type AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { chromium } from "@playwright/test"
import { browserTest } from "../../../lib/browser-test.ts"
import { testRoot } from "../../../lib/test-exam.ts"

// These tests run the real command, `node scripts/progress-fetch.mts`, against a small local site with made-up cards and a scratch
// profile and output folder. No real Google page, account or progress is involved. The address in the page is an invented one.

const quiz = path.join(testRoot, "quiz")
const ACCOUNT = "learner@example.test"

type Site = { url: string; requests: string[]; close: () => Promise<void> }

const cardsFor = (names: string[], view: string): string =>
  names.map((name, index) => `<ql-activity-card name="${name}" type="${index === 0 ? "lab" : "course"}" viewmode="${view}" ${index < 2 ? "completed" : "progress=\"0.25\""}></ql-activity-card>`).join("")

// A course's made-up id on a made-up path: the path number, then its place in the list.
const courseId = (pathNumber: number, index: number): number => pathNumber * 10 + index + 1

// The units a made-up course page lists: an intro, a recap and the quiz. The first two courses are finished.
const unitsFor = (index: number, number: number): string =>
  `<ql-activity-card name="Intro" type="html_bundle" completed></ql-activity-card>` +
  `<ql-activity-card name="Recap" type="html_bundle" ${index < 2 ? "completed" : ""}></ql-activity-card>` +
  `<ql-activity-card name="Quiz" type="quiz" ${index < 2 ? `completed path="/paths/${number}/course_sessions/${courseId(number, index) + 5000}/quizzes/${courseId(number, index) + 9000}"` : ""}></ql-activity-card>`

// Two made-up exams, two made-up paths. Path 333 has no cards (a failing exam).
const PATHS: Record<string, string[]> = {
  "/paths/111": ["Alpha Lab", "Alpha Course", "Alpha Started"],
  "/paths/222": ["Beta Lab", "Beta Course", "Beta Started"],
  "/paths/333": [],
}

// mischief: "popup" opens a lesson page in a new tab; "redirect" sends the tab to a lesson page; "iframe" embeds a lesson page.
async function startSite(signedInAddress: string, mischief?: "popup" | "redirect" | "iframe" | "dashboard", hangAccount = false): Promise<Site> {
  const requests: string[] = []
  const siteUrlOf = (request: import("node:http").IncomingMessage): string => `http://${request.headers.host}`
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? "/", "http://x").pathname
    requests.push(pathname)
    response.setHeader("content-type", "text/html")
    if (pathname === "/users/edit" && hangAccount) {
      // The account page never answers, so a test can interrupt the command while its Chrome is up.
      return
    }
    if (pathname === "/users/edit") {
      response.end(`<html><body><input value="${signedInAddress}"></body></html>`)
    } else if (pathname === "/dashboard") {
      response.end(`<html><body><ql-activity-card name="Recommended" type="learning_path"></ql-activity-card></body></html>`)
    } else if (mischief === "dashboard" && /^\/paths\/\d+\/course_templates\/\d+$/.test(pathname)) {
      // Like the real site for an address that is no course page: the server sends the browser to the dashboard.
      response.statusCode = 302
      response.setHeader("location", "/dashboard")
      response.end()
    } else if (/^\/paths\/\d+\/course_templates\/\d+$/.test(pathname)) {
      const [, , number, , id] = pathname.split("/")
      const index = (PATHS[`/paths/${number}`] ?? []).findIndex((_, place) => courseId(Number(number), place) === Number(id))
      response.end(`<html><body><h1>Made-up course</h1><div id="wrap">${index < 0 ? "" : unitsFor(index, Number(number))}</div></body></html>`)
    } else if (/^\/paths\/\d+\/course_sessions\/\d+\/quizzes\/\d+$/.test(pathname)) {
      // Like the real site, a course session's quiz page lands on the course's own quiz page.
      const [, , number, , session, , quiz] = pathname.split("/")
      response.statusCode = 302
      response.setHeader("location", `/paths/${number}/course_templates/${Number(session) - 5000}/quizzes/${quiz}`)
      response.end()
    } else if (/^\/paths\/\d+\/course_templates\/\d+\/quizzes\/\d+$/.test(pathname)) {
      response.end(`<html><body><h1>Made-up quiz</h1><script>
customElements.define("ql-quiz-header", class extends HTMLElement {
  connectedCallback() { this.attachShadow({ mode: "open" }).innerHTML = '<span class="percentage-grade"> Your score : 80 %</span>' }
})
document.body.append(document.createElement("ql-quiz-header"))
</script></body></html>`)
    } else if (PATHS[pathname]) {
      const names = PATHS[pathname] as string[]
      const number = Number(pathname.split("/")[2])
      // The path page names every course and its page in structured data, as the real page does.
      const structured = JSON.stringify({ "@type": "Collection", hasPart: names.map((name, place) => ({ "@type": "Course", name, url: `${siteUrlOf(request)}/course_templates/${courseId(number, place)}` })) })
      // Every mischief first tells the site that the page's script ran, so a run that "refused" a popup is proved to have been attacked.
      const script = mischief === undefined ? "" : "fetch('/beacon')\n" + (mischief === "popup"
        ? "window.open('/lessons/1')"
        : mischief === "redirect"
          ? "location.href = '/lessons/2'"
          : "const frame = document.createElement('iframe'); frame.src = '/lessons/3'; document.body.append(frame)")
      response.end(`<html><head><script type="application/ld+json">${structured}</script></head><body><h1>Made-up path</h1>
<ql-button-group id="view-selector"></ql-button-group>
<div id="wrap">${cardsFor(names, "grid")}</div>
<script>
// Like the real page, the view switch is a custom element whose buttons live in its shadow root.
customElements.define("ql-button-group", class extends HTMLElement {
  connectedCallback() {
    const root = this.attachShadow({ mode: "open" })
    root.innerHTML = '<button type="button" aria-label="Grid">Grid</button><button type="button" aria-label="List">List</button>'
    root.querySelector('[aria-label="List"]').addEventListener("click", () => {
      document.getElementById("wrap").innerHTML = ${JSON.stringify(cardsFor(names, "list"))}
    })
  }
})
${script}
</script></body></html>`)
    } else {
      response.end("<html><body>a lesson</body></html>")
    }
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const port = (server.address() as AddressInfo).port
  return { url: `http://127.0.0.1:${port}`, requests, close: () => new Promise<void>((resolve) => server.close(() => resolve())) }
}

async function freePort(): Promise<number> {
  const probe = createNetServer()
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve))
  const port = (probe.address() as { port: number }).port
  await new Promise<void>((resolve) => probe.close(() => resolve()))
  return port
}

async function exists(file: string): Promise<boolean> {
  return stat(file).then(() => true, () => false)
}

// A scratch server root with the exams named (id -> path number), a scratch profile and a scratch output folder.
async function scratch(exams: Record<string, number | null> = { "alpha-test": 111, "beta-test": 222 }, siteUrl = "https://skills.example.test"): Promise<{ base: string; env: Record<string, string> }> {
  const base = await mkdtemp(path.join(tmpdir(), "progress-run-"))
  for (const [id, number] of Object.entries(exams)) {
    await mkdir(path.join(base, "root", "exams", id), { recursive: true })
    const meta: Record<string, unknown> = { id, title: `Made-up ${id}` }
    if (number !== null) meta.certification = { learningPath: `${siteUrl}/paths/${number}` }
    await writeFile(path.join(base, "root", "exams", id, "exam.json"), JSON.stringify(meta))
  }
  return {
    base,
    env: {
      QUIZ_ROOT: path.join(base, "root"),
      PROGRESS_PROFILE_DIR: path.join(base, "progress-profile"),
      READING_PROFILE_DIR: path.join(base, "crawl-profile"),
      PROGRESS_OUT_DIR: path.join(base, "out"),
      PROGRESS_CDP_PORT: String(await freePort()),
      READING_SITE: siteUrl,
    },
  }
}

async function run(env: Record<string, string | undefined>, args: string[] = []): Promise<{ code: number | null; out: string; err: string }> {
  const merged: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: "1", ...env }
  for (const key of Object.keys(merged)) if (merged[key] === undefined) delete merged[key]
  const child = spawn(process.execPath, ["scripts/progress-fetch.mts", ...args], { cwd: quiz, env: merged })
  let out = ""
  let err = ""
  child.stdout.on("data", (chunk) => { out += String(chunk) })
  child.stderr.on("data", (chunk) => { err += String(chunk) })
  const code = await new Promise<number | null>((resolve) => child.on("close", resolve))
  return { code, out, err }
}

test("the fetch refuses, before any browser starts, when the profile is the crawl's, or the output folder would be in the repository", { timeout: 60_000 }, async () => {
  const { base, env } = await scratch()
  try {
    const crawl = await run({ ...env, PROGRESS_PROFILE_DIR: env.READING_PROFILE_DIR })
    assert.equal(crawl.code, 1)
    assert.match(crawl.err, /crawl's profile folder/)
    const inside = await run({ ...env, PROGRESS_OUT_DIR: path.join(testRoot, "temp", "progress-test-out") })
    assert.equal(inside.code, 1)
    assert.match(inside.err, /inside a git repository/)
    assert.equal(await exists(path.join(testRoot, "temp", "progress-test-out")), false)
  } finally {
    await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
})

test("an output folder that is a link into a repository checkout, or a run while another is running, is refused before any browser starts", { timeout: 60_000 }, async () => {
  const { base, env } = await scratch()
  try {
    await mkdir(path.join(base, "checkout", ".git"), { recursive: true })
    await symlink(path.join(base, "checkout"), path.join(base, "out-link"))
    const linked = await run({ ...env, PROGRESS_OUT_DIR: path.join(base, "out-link", "progress") })
    assert.equal(linked.code, 1)
    assert.match(linked.err, /inside a git repository/)
    assert.equal(await exists(path.join(base, "checkout", "progress")), false, "nothing is created through the link")
    // A lock held by a live process (this one) is another progress command running.
    await writeFile(`${env.PROGRESS_PROFILE_DIR}.lock`, String(process.pid))
    const busy = await run(env)
    assert.equal(busy.code, 1)
    assert.match(busy.err, /Another progress command is already running/)
    assert.equal(await exists(env.PROGRESS_OUT_DIR as string), false)
  } finally {
    await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
})

const noPathPage = (site: Site): boolean => !site.requests.some((request) => request.startsWith("/paths/"))

async function withSite<T>(address: string, mischief: "popup" | "redirect" | "iframe" | "dashboard" | undefined, exams: Record<string, number | null>, body: (site: Site, env: Record<string, string>) => Promise<T>): Promise<T> {
  const site = await startSite(address, mischief)
  const { base, env } = await scratch(exams, site.url)
  try {
    return await body(site, { ...env, READING_SITE: site.url })
  } finally {
    await site.close()
    await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
}

const unitsOf = (finished: boolean): unknown[] => [
  { name: "Intro", kind: "html_bundle", done: true },
  { name: "Recap", kind: "html_bundle", done: finished },
  finished ? { name: "Quiz", kind: "quiz", done: true, score: 80 } : { name: "Quiz", kind: "quiz", done: false },
]

const TWO = { "alpha-test": 111, "beta-test": 222 }

const readFileOf = async (env: Record<string, string>, exam: string): Promise<{ text: string; file: Record<string, unknown> }> => {
  const text = await readFile(path.join(env.PROGRESS_OUT_DIR as string, `${exam}.json`), "utf8")
  return { text, file: JSON.parse(text) as Record<string, unknown> }
}

browserTest("a signed-out profile stops the fetch: no file, and no path page is ever opened", { timeout: 120_000 }, async () => {
  await withSite("", undefined, TWO, async (site, env) => {
    const result = await run(env)
    assert.equal(result.code, 1, result.err)
    assert.match(result.err, /Could not confirm that an account is signed in/)
    assert.match(result.err, /stopped before any exam was read; no file was changed/)
    assert.ok(!result.err.includes("@"), "the message holds no address")
    assert.equal(await exists(env.PROGRESS_OUT_DIR as string), false)
    assert.ok(noPathPage(site), site.requests.join(" "))
  })
})

browserTest("a course page that lands somewhere else is never read as the course's units: the exam stops and writes nothing", { timeout: 120_000 }, async () => {
  await withSite(ACCOUNT, "dashboard", { "alpha-test": 111 }, async (_site, env) => {
    const result = await run({ ...env, PROGRESS_CARDS_WAIT_MS: "5000" })
    assert.equal(result.code, 1)
    assert.match(result.err, /did not open as a course page|tried to navigate away/)
    assert.equal(await exists(path.join(env.PROGRESS_OUT_DIR as string, "alpha-test.json")), false)
  })
})

browserTest("with no argument every exam with a learning path gets its own file; an argument limits it to one; an unknown exam is refused", { timeout: 180_000 }, async (t) => {
  await t.test("no argument: both exams, the exam without a path named as skipped", async () => {
    await withSite(ACCOUNT, undefined, { ...TWO, "no-path-test": null }, async (site, env) => {
      const result = await run(env)
      assert.equal(result.code, 0, result.err)
      assert.match(result.out, /Skipped, no learning path in exam\.json: no-path-test/)
      assert.ok(result.out.includes(`Signed in as ${ACCOUNT}`), "the console names the signed-in account")
      assert.match(result.out, /^ {2}100% ✔ Alpha Course$/m, "the console lists each activity with its percent and tick")
      assert.match(result.out, /^ {2} 25% {3}Beta Started$/m, "the console lists a course in progress with its percent and no tick")
      assert.match(result.out, /Quiz \(quiz\) 80%/, "the console lists each completed quiz with its score")
      assert.ok(site.requests.some((request) => /\/quizzes\//.test(request)), "a completed quiz's page was read")
      assert.ok(!site.requests.includes("/paths/111/course_templates/1111"), "a lab has no course page and none was opened")
      for (const number of [111, 222]) {
        const open = courseId(number, 2)
        assert.ok(!site.requests.some((request) => request.includes(`/paths/${number}/course_sessions/${open + 5000}/quizzes/`) || request.includes(`/paths/${number}/course_templates/${open}/quizzes/`)), `the quiz of the unfinished course ${open} was not opened`)
      }
      assert.match(result.out, /\n✔ alpha-test:/, "a blank line starts each exam's block")
      // The made-up exams have no public reading bundle to load, so the marking says so on one line and never fails the exam. The marking itself is proved in read-marks.test.ts, which saves to a real file.
      assert.match(result.out, /read marks: not done \(/, "the console says the read marks were not done")
      for (const [exam, number, prefix] of [["alpha-test", 111, "Alpha"], ["beta-test", 222, "Beta"]] as const) {
        const { text, file } = await readFileOf(env, exam)
        assert.ok(!text.includes("@"), "the file holds no address")
        assert.deepEqual(Object.keys(file), ["fetchedAt", "exam", "path", "account", "activities"])
        assert.equal(file.exam, exam)
        assert.equal(file.path, number)
        assert.equal(file.account, "real")
        assert.ok(Number.isFinite(Date.parse(file.fetchedAt as string)))
        assert.deepEqual(file.activities, [
          { name: `${prefix} Lab`, kind: "lab", percent: 100, done: true, units: [] },
          { name: `${prefix} Course`, kind: "course", percent: 100, done: true, units: unitsOf(true) },
          { name: `${prefix} Started`, kind: "course", percent: 25, done: false, units: unitsOf(false) },
        ])
      }
      assert.ok(!(await exists(path.join(env.PROGRESS_OUT_DIR as string, "no-path-test.json"))))
      assert.equal((await stat(env.PROGRESS_OUT_DIR as string)).mode & 0o077, 0, "the progress folder is private to its owner")
      assert.ok(site.requests.includes("/paths/111") && site.requests.includes("/paths/222"))
    })
  })
  await t.test("an argument: only that exam's path page is opened", async () => {
    await withSite(ACCOUNT, undefined, TWO, async (site, env) => {
      const result = await run(env, ["beta-test"])
      assert.equal(result.code, 0, result.err)
      assert.ok(await exists(path.join(env.PROGRESS_OUT_DIR as string, "beta-test.json")))
      assert.ok(!(await exists(path.join(env.PROGRESS_OUT_DIR as string, "alpha-test.json"))))
      assert.ok(!site.requests.includes("/paths/111"))
    })
  })
  await t.test("an unknown exam exits 2 before any browser starts", async () => {
    const { base, env } = await scratch(TWO)
    try {
      const result = await run(env, ["nope-test"])
      assert.equal(result.code, 2)
      assert.match(result.err, /Unknown exam "nope-test"\. Exams with a learning path: alpha-test, beta-test/)
    } finally {
      await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    }
  })
})

browserTest("one exam failing does not stop the others, and the exit code says so", { timeout: 120_000 }, async () => {
  await withSite(ACCOUNT, undefined, { "alpha-test": 111, "broken-test": 333 }, async (_site, env) => {
    const result = await run({ ...env, PROGRESS_CARDS_WAIT_MS: "2000" })
    assert.equal(result.code, 1)
    assert.match(result.err, /broken-test:/)
    assert.ok(await exists(path.join(env.PROGRESS_OUT_DIR as string, "alpha-test.json")))
    assert.ok(!(await exists(path.join(env.PROGRESS_OUT_DIR as string, "broken-test.json"))))
  })
})

browserTest("a page that opens, embeds or redirects to a lesson is refused: no lesson is requested", { timeout: 180_000 }, async (t) => {
  for (const mischief of ["popup", "redirect", "iframe"] as const) {
    await t.test(mischief, async () => {
      await withSite(ACCOUNT, mischief, { "alpha-test": 111 }, async (site, env) => {
        // A refused navigation leaves the tab on an error page, so the cards never come: a short wait ends the exam at once.
        const result = await run({ ...env, PROGRESS_CARDS_WAIT_MS: "3000" })
        assert.ok(!site.requests.some((request) => request.startsWith("/lessons")), `a lesson was requested: ${site.requests.join(" ")}`)
        // A refused attempt is counted: the exam fails with the guard's reason and writes nothing. The page's script is proved to have run.
        assert.ok(site.requests.includes("/beacon"), `the page's script did not run: ${site.requests.join(" ")}`)
        const wrote = await exists(path.join(env.PROGRESS_OUT_DIR as string, "alpha-test.json"))
        if (mischief === "popup") {
          // The page listener closes the popup before it navigates, so nothing reaches the guard and the exam is read. Without that listener
          // the popup's own navigation would reach the guard and this case would exit 1.
          assert.equal(result.code, 0, result.err)
          assert.equal(wrote, true)
        } else {
          assert.equal(result.code, 1, result.err)
          assert.match(result.err, /tried to navigate away/)
          assert.equal(wrote, false)
        }
      })
    })
  }
})

test("the command takes at most one exam and no options, so a second exam or a flag is refused before any browser starts", { timeout: 60_000 }, async () => {
  const { base, env } = await scratch(TWO)
  try {
    for (const args of [["alpha-test", "beta-test"], ["--dry-run"], ["alpha-test", "--all"]]) {
      const result = await run(env, args)
      assert.equal(result.code, 2, args.join(" "))
      assert.match(result.err, /Usage: pnpm progress:fetch \[exam\]/)
    }
    assert.equal(await exists(env.PROGRESS_OUT_DIR as string), false)
  } finally {
    await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
})

const sleepMs = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

async function chromeAnswers(port: number): Promise<boolean> {
  return fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1_000) }).then(() => true, () => false)
}

// Polls until the check holds or the deadline passes; never a fixed sleep.
async function until(check: () => Promise<boolean>, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await sleepMs(100)) if (await check()) return true
  return false
}

// A Chrome started by hand on a profile and a port, as an earlier fetch or a login window would be.
function startChrome(profile: string, port: number, extra: string[] = []): { pid: number; stop: () => void } {
  const child = spawn(chromium.executablePath(), ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, ...extra], { stdio: "ignore", detached: true })
  child.unref()
  return { pid: child.pid as number, stop: () => { try { process.kill(-(child.pid as number), "SIGKILL") } catch { child.kill("SIGKILL") } } }
}

// The pid listening on a port, or null where lsof cannot say (so a test that needs it skips that one assertion).
function listenerPid(port: number): number | null {
  const found = spawnSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], { encoding: "utf8" })
  const pid = Number((found.stdout ?? "").split("\n")[0])
  return found.error || !Number.isInteger(pid) || pid <= 0 ? null : pid
}

// Leaves a profile as a real one is left: "Continue where you left off" is on, and the last session held a tab on the site's lesson page.
async function seedLessonSession(profile: string, siteUrl: string): Promise<void> {
  mkdirSync(path.join(profile, "Default"), { recursive: true })
  writeFileSync(path.join(profile, "Default", "Preferences"), JSON.stringify({ session: { restore_on_startup: 1 } }))
  const port = Number(await freePort())
  const seeding = startChrome(profile, port)
  try {
    assert.ok(await until(() => chromeAnswers(port), 20_000), "the seeding Chrome did not start")
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
    const page = await (browser.contexts()[0] as import("@playwright/test").BrowserContext).newPage()
    await page.goto(`${siteUrl}/lessons/9`)
    await browser.newBrowserCDPSession().then((closer) => closer.send("Browser.close")).catch(() => {})
    assert.ok(await until(async () => !(await chromeAnswers(port)), 20_000), "the seeding Chrome did not close")
  } finally {
    seeding.stop()
  }
  const sessions = path.join(profile, "Default", "Sessions")
  const saved = readdirSync(sessions).map((name) => readFileSync(path.join(sessions, name), "latin1")).join("")
  assert.ok(saved.includes("/lessons/9"), "the seeded session does not hold the lesson tab, so a test built on it proves nothing")
}

// The invariant, not one mechanism: however a tab left on a lesson could come back, no lesson is ever requested. Measured with the Chrome
// this repo runs: a plain headless start restores no tab, so here the saved-session deletion and the guard are defence in depth, and this
// test fails if a Chrome restored the tab and neither held. The deletion itself is pinned by progress-session.test.ts.
browserTest("a tab Chrome would restore from the last session, left on a lesson, is never requested", { timeout: 120_000 }, async () => {
  await withSite(ACCOUNT, undefined, { "alpha-test": 111 }, async (site, env) => {
    await seedLessonSession(env.PROGRESS_PROFILE_DIR as string, site.url)
    site.requests.length = 0
    const result = await run(env)
    assert.equal(result.code, 0, result.err)
    assert.ok(!site.requests.some((request) => request.startsWith("/lessons")), `a lesson was requested: ${site.requests.join(" ")}`)
    assert.ok(await exists(path.join(env.PROGRESS_OUT_DIR as string, "alpha-test.json")))
  })
})

browserTest("an interrupted fetch leaves no Chrome on its port", { timeout: 120_000 }, async () => {
  const site = await startSite(ACCOUNT, undefined, true)
  const { base, env } = await scratch({ "alpha-test": 111 }, site.url)
  const port = Number(env.PROGRESS_CDP_PORT)
  const merged: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: "1", ...env, READING_SITE: site.url }
  const child = spawn(process.execPath, ["scripts/progress-fetch.mts"], { cwd: quiz, env: merged })
  const closed = new Promise<number | null>((resolve) => child.on("close", resolve))
  try {
    assert.ok(await until(() => chromeAnswers(port), 30_000), "the command's Chrome did not come up")
    child.kill("SIGINT")
    assert.equal(await closed, 130)
    assert.ok(await until(async () => !(await chromeAnswers(port)), 10_000), "a Chrome is still listening on the port after the interrupt")
  } finally {
    // A test that failed early must not leave the command, or its Chrome, running: the command's own interrupt does the cleaning.
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGINT")
      await Promise.race([closed, sleepMs(10_000)])
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL")
    }
    // A command that was killed outright cannot clean up after itself: stop what still listens on the port, so no later test meets it.
    if (await chromeAnswers(port)) {
      const left = listenerPid(port)
      if (left !== null) {
        try { process.kill(-left, "SIGKILL") } catch { process.kill(left, "SIGKILL") }
      }
    }
    await site.close()
    await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
})

browserTest("a Chrome already on the port is refused, not attached to and not closed", { timeout: 120_000 }, async () => {
  const site = await startSite(ACCOUNT)
  const { base, env } = await scratch({ "alpha-test": 111 }, site.url)
  const port = Number(env.PROGRESS_CDP_PORT)
  const other = startChrome(path.join(base, "other-profile"), port)
  try {
    assert.ok(await until(() => chromeAnswers(port), 20_000), "the other Chrome did not start")
    // The listener is the Chrome this test started, not some other process that took the port first (where lsof can say).
    const listener = listenerPid(port)
    if (listener !== null) assert.equal(listener, other.pid, "something else listens on the port")
    const result = await run({ ...env, READING_SITE: site.url })
    assert.equal(result.code, 1)
    assert.match(result.err, /Something already listens on port/)
    assert.match(result.err, /pkill -f progress-profile/)
    assert.equal(await chromeAnswers(port), true, "the other Chrome was closed")
    assert.equal(site.requests.length, 0, "the command went on to open pages")
  } finally {
    other.stop()
    await site.close()
    await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
})
