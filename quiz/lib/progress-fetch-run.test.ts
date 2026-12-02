import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { createServer as createNetServer, type AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { browserTest } from "./browser-test.ts"
import { testRoot } from "./test-pack.ts"

// These tests run the real command, `node scripts/progress-fetch.mts`, against a small local site with made-up cards and a scratch
// profile and output folder. No real Google page, account or progress is involved. The address in the page is an invented one.

const quiz = path.join(testRoot, "quiz")
const ACCOUNT = "learner@example.test"

type Site = { url: string; requests: string[]; close: () => Promise<void> }

const cardsFor = (names: string[], view: string): string =>
  names.map((name, index) => `<ql-activity-card name="${name}" type="${index === 0 ? "lab" : "course"}" viewmode="${view}" ${index < 2 ? "completed" : "progress=\"0.25\""}></ql-activity-card>`).join("")

// Two made-up exams, two made-up paths. Path 333 has no cards (a failing exam).
const PATHS: Record<string, string[]> = {
  "/paths/111": ["Alpha Lab", "Alpha Course", "Alpha Started"],
  "/paths/222": ["Beta Lab", "Beta Course", "Beta Started"],
  "/paths/333": [],
}

// mischief: "popup" opens a lesson page in a new tab; "redirect" sends the tab to a lesson page.
async function startSite(signedInAddress: string, mischief?: "popup" | "redirect"): Promise<Site> {
  const requests: string[] = []
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? "/", "http://x").pathname
    requests.push(pathname)
    response.setHeader("content-type", "text/html")
    if (pathname === "/users/edit") {
      response.end(`<html><body><input value="${signedInAddress}"></body></html>`)
    } else if (PATHS[pathname]) {
      const names = PATHS[pathname] as string[]
      const script = mischief === "popup"
        ? "window.open('/lessons/1')"
        : mischief === "redirect"
          ? "location.href = '/lessons/2'"
          : ""
      response.end(`<html><body><h1>Made-up path</h1>
<div id="view-selector"><button type="button" id="grid">Grid</button><button type="button" id="list">List</button></div>
<div id="wrap">${cardsFor(names, "grid")}</div>
<script>
document.getElementById("list").addEventListener("click", () => {
  document.getElementById("wrap").innerHTML = ${JSON.stringify(cardsFor(names, "list"))}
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
async function scratch(exams: Record<string, number | null> = { "alpha-test": 111, "beta-test": 222 }): Promise<{ base: string; env: Record<string, string> }> {
  const base = await mkdtemp(path.join(tmpdir(), "progress-run-"))
  for (const [id, number] of Object.entries(exams)) {
    await mkdir(path.join(base, "root", "exams", id), { recursive: true })
    const meta: Record<string, unknown> = { id, title: `Made-up ${id}` }
    if (number !== null) meta.learningPath = `https://skills.example.test/paths/${number}`
    await writeFile(path.join(base, "root", "exams", id, "pack.json"), JSON.stringify(meta))
  }
  return {
    base,
    env: {
      QUIZ_ROOT: path.join(base, "root"),
      PROGRESS_PROFILE_DIR: path.join(base, "progress-profile"),
      READING_PROFILE_DIR: path.join(base, "crawl-profile"),
      PROGRESS_OUT_DIR: path.join(base, "out"),
      PROGRESS_CDP_PORT: String(await freePort()),
      PROGRESS_GOOGLE_ACCOUNT: ACCOUNT,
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

test("the fetch refuses, before any browser starts, when the account is unset, the profile is the crawl's, or the output folder would be in the repository", { timeout: 60_000 }, async () => {
  const { base, env } = await scratch()
  try {
    const unset = await run({ ...env, PROGRESS_GOOGLE_ACCOUNT: undefined })
    assert.equal(unset.code, 1)
    assert.match(unset.err, /PROGRESS_GOOGLE_ACCOUNT is not set/)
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

const noPathPage = (site: Site): boolean => !site.requests.some((request) => request.startsWith("/paths/"))

async function withSite<T>(address: string, mischief: "popup" | "redirect" | undefined, exams: Record<string, number | null>, body: (site: Site, env: Record<string, string>) => Promise<T>): Promise<T> {
  const { base, env } = await scratch(exams)
  const site = await startSite(address, mischief)
  try {
    return await body(site, { ...env, READING_SITE: site.url })
  } finally {
    await site.close()
    await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
}

const TWO = { "alpha-test": 111, "beta-test": 222 }

const readFileOf = async (env: Record<string, string>, exam: string): Promise<{ text: string; file: Record<string, unknown> }> => {
  const text = await readFile(path.join(env.PROGRESS_OUT_DIR as string, `${exam}.json`), "utf8")
  return { text, file: JSON.parse(text) as Record<string, unknown> }
}

browserTest("a wrong signed-in account stops the fetch: no file, and no path page is ever opened", { timeout: 120_000 }, async () => {
  await withSite("someone-else@example.test", undefined, TWO, async (site, env) => {
    const result = await run(env)
    assert.equal(result.code, 1, result.err)
    assert.match(result.err, /not PROGRESS_GOOGLE_ACCOUNT/)
    assert.ok(!result.err.includes("@"), "the message holds no address")
    assert.equal(await exists(env.PROGRESS_OUT_DIR as string), false)
    assert.ok(noPathPage(site), site.requests.join(" "))
  })
})

browserTest("with no argument every exam with a learning path gets its own file; an argument limits it to one; an unknown exam is refused", { timeout: 180_000 }, async (t) => {
  await t.test("no argument: both exams, the exam without a path named as skipped", async () => {
    await withSite(ACCOUNT, undefined, { ...TWO, "no-path-test": null }, async (site, env) => {
      const result = await run(env)
      assert.equal(result.code, 0, result.err)
      assert.match(result.out, /Skipped, no learning path in pack\.json: no-path-test/)
      for (const [exam, number, prefix] of [["alpha-test", 111, "Alpha"], ["beta-test", 222, "Beta"]] as const) {
        const { text, file } = await readFileOf(env, exam)
        assert.ok(!text.includes("@"), "the file holds no address")
        assert.deepEqual(Object.keys(file), ["fetchedAt", "exam", "path", "account", "activities"])
        assert.equal(file.exam, exam)
        assert.equal(file.path, number)
        assert.equal(file.account, "real")
        assert.ok(Number.isFinite(Date.parse(file.fetchedAt as string)))
        assert.deepEqual(file.activities, [
          { name: `${prefix} Lab`, kind: "lab", percent: 100, done: true },
          { name: `${prefix} Course`, kind: "course", percent: 100, done: true },
          { name: `${prefix} Started`, kind: "course", percent: 25, done: false },
        ])
      }
      assert.ok(!(await exists(path.join(env.PROGRESS_OUT_DIR as string, "no-path-test.json"))))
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
    const result = await run(env)
    assert.equal(result.code, 1)
    assert.match(result.err, /broken-test:/)
    assert.ok(await exists(path.join(env.PROGRESS_OUT_DIR as string, "alpha-test.json")))
    assert.ok(!(await exists(path.join(env.PROGRESS_OUT_DIR as string, "broken-test.json"))))
  })
})

browserTest("a page that opens or redirects to a lesson is refused: no lesson is requested", { timeout: 180_000 }, async (t) => {
  for (const mischief of ["popup", "redirect"] as const) {
    await t.test(mischief, async () => {
      await withSite(ACCOUNT, mischief, { "alpha-test": 111 }, async (site, env) => {
        const result = await run(env)
        assert.ok(!site.requests.some((request) => request.startsWith("/lessons")), `a lesson was requested: ${site.requests.join(" ")}`)
        if (mischief === "redirect") {
          assert.equal(result.code, 1, result.err)
          assert.match(result.err, /tried to navigate away/)
          assert.equal(await exists(path.join(env.PROGRESS_OUT_DIR as string, "alpha-test.json")), false)
        } else {
          assert.equal(result.code, 0, result.err)
        }
      })
    })
  }
})
