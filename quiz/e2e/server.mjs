import { createHash } from "node:crypto"
import { spawn, spawnSync } from "node:child_process"
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { connect, createServer } from "node:net"
import path from "node:path"
import { fileURLToPath } from "node:url"
import "./content-fixture.mjs"
import { seedNight } from "./night-fixture.mjs"
import { seedVoice } from "./voice-fixture.mjs"
import { browserServerEnv, e2eBasePort, e2eScratch } from "./server-env.mjs"

// This server's own port: the one its QUIZ_E2E_PORT names (the second worker's server is started with the next port).
const port = e2eBasePort()
async function checkPort() {
  const probe = createServer()
  try {
    await new Promise((resolve, reject) => {
      probe.once("error", reject)
      probe.listen(port, "localhost", resolve)
    })
  } catch (error) {
    throw new Error(`E2E port ${port} is unavailable. Set QUIZ_E2E_PORT to a free base port; the port after it must also be free (the second worker's server).`, { cause: error })
  }
  await new Promise((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()))
}
await checkPort()

// The second and later servers do not build: they start from the first server's build, once it is listening.
const buildPort = process.env.QUIZ_E2E_BUILD_PORT ? Number(process.env.QUIZ_E2E_BUILD_PORT) : undefined
async function waitForBuild() {
  const deadline = Date.now() + 295_000
  while (Date.now() < deadline) {
    const up = await new Promise((resolve) => {
      const socket = connect(buildPort, "localhost")
      socket.once("connect", () => { socket.destroy(); resolve(true) })
      socket.once("error", () => resolve(false))
    })
    if (up) return
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`The server on port ${buildPort} that builds the app never started listening.`)
}

// A fixed scratch folder per port (the port check above stops two servers sharing one), so the tests also know where
// the server keeps its private readings.
const scratch = e2eScratch(port)
await rm(scratch, { recursive: true, force: true })
await mkdir(scratch, { recursive: true, mode: 0o700 })
await mkdir(path.join(scratch, "scores"))
// A scratch copy of the exams, with one more that has no course to read, so the tests can serve an exam the repo
// does not ship. It is the second exam with its Read Aloud courses taken out.
const root = path.join(scratch, "root")
await mkdir(path.join(root, "quiz"), { recursive: true })
await cp(fileURLToPath(new URL("../../exams", import.meta.url)), path.join(root, "exams"), { recursive: true })
const bare = path.join(root, "exams", "no-course-test")
await cp(path.join(root, "exams", "agentic-architect"), bare, { recursive: true })

// An exam with one public course in the Rise format, so the browser tests can open a Rise reading. No shipped exam has one:
// every Agentic Architect course is captured from Google Skills, and the other exam's courses are not Rise.
const riseOnly = path.join(root, "exams", "rise-test")
await cp(path.join(root, "exams", "agentic-architect"), riseOnly, { recursive: true })
const riseMeta = JSON.parse(await readFile(path.join(riseOnly, "exam.json"), "utf8"))
await writeFile(path.join(riseOnly, "exam.json"), JSON.stringify({ ...riseMeta, id: "rise-test", title: "Exam With A Rise Course" }, null, 2))
const riseCourses = JSON.parse(await readFile(path.join(riseOnly, "reading.json"), "utf8"))
await writeFile(path.join(riseOnly, "reading.json"), JSON.stringify({
  source: riseCourses.source,
  path: riseCourses.path,
  bundleBase: riseCourses.bundleBase,
  courses: [{ id: "1", template: "9001", title: "Synthetic Rise course", folder: "T-X/v1/EN", format: "rise" }],
}, null, 2))
const meta = JSON.parse(await readFile(path.join(bare, "exam.json"), "utf8"))
await writeFile(path.join(bare, "exam.json"), JSON.stringify({ ...meta, id: "no-course-test", title: "Exam With No Course" }, null, 2))
await rm(path.join(bare, "reading.json"))
// An exam that says it is unfinished: its glossary, scenes, study topics and questions are empty, with a notice. No shipped exam is in
// that state any more, so the browser test of the unfinished notices serves this one.
const unfinished = path.join(root, "exams", "unfinished-test")
await cp(path.join(root, "exams", "agentic-architect"), unfinished, { recursive: true })
const unfinishedMeta = JSON.parse(await readFile(path.join(unfinished, "exam.json"), "utf8"))
const unfinishedNotice = "Unfinished: the glossary, the voice scenes, the study topics and the practice questions are not written yet, so only the course readings are available for this exam."
await writeFile(path.join(unfinished, "exam.json"), JSON.stringify({ ...unfinishedMeta, id: "unfinished-test", title: "Exam Not Written Yet", notice: unfinishedNotice, homeNotice: unfinishedNotice, notAsked: [] }, null, 2))
const unfinishedSections = JSON.parse(await readFile(path.join(unfinished, "sections.json"), "utf8"))
await writeFile(path.join(unfinished, "sections.json"), JSON.stringify(unfinishedSections.map((section) => ({ ...section, studySections: [] })), null, 2))
await writeFile(path.join(unfinished, "glossary.yaml"), "validated: 2026-01-01\nentries: []\n")
await writeFile(path.join(unfinished, "terms.txt"), "# No terms yet.\n")
await writeFile(path.join(unfinished, "scenes.json"), "[]\n")
await writeFile(path.join(unfinished, "study.json"), JSON.stringify({ sections: [], questions: [] }))
// An exam of terms alone: the glossary is kept, and the scenes, study topics and written questions are empty, with no notice of its own. It
// has no vendor or certification, so the tests of the capability table see what each page says when it waits for content.
const termsOnly = path.join(root, "exams", "terms-only-test")
await cp(path.join(root, "exams", "agentic-architect"), termsOnly, { recursive: true })
const termsMeta = JSON.parse(await readFile(path.join(termsOnly, "exam.json"), "utf8"))
delete termsMeta.homeNotice
delete termsMeta.notice
delete termsMeta.certification
delete termsMeta.vendor
termsMeta.kind = "notes"
await writeFile(path.join(termsOnly, "exam.json"), JSON.stringify({ ...termsMeta, id: "terms-only-test", title: "Exam Of Terms Alone", notAsked: [] }, null, 2))
const termsSections = JSON.parse(await readFile(path.join(termsOnly, "sections.json"), "utf8"))
await writeFile(path.join(termsOnly, "sections.json"), JSON.stringify(termsSections.map((section) => ({ ...section, studySections: [] })), null, 2))
await writeFile(path.join(termsOnly, "scenes.json"), "[]\n")
await writeFile(path.join(termsOnly, "study.json"), JSON.stringify({ sections: [], questions: [] }))
await rm(path.join(termsOnly, "reading.json"), { force: true })
// An explicit empty file override also blocks a QUIZ_SCORES_FILE from .env.local. The scratch folder
// keeps one file per exam, and the chosen exam and Night recording stay in scratch as well.
const env = browserServerEnv(process.env, scratch, root)
const privateText = ["Synthetic private fixture", "used only by the offline browser test."].join(" ")
// A second synthetic page with two paragraphs, for the next-paragraph and leave-the-page checks. Its lines are joined here
// so the whole text never appears in a tracked file, which the check below enforces for every fixture text.
const twoParagraphs = [["First synthetic", "paragraph."].join(" "), ["Second synthetic", "paragraph."].join(" ")].join("\n")
const privateCourse = path.join(env.QUIZ_PRIVATE_DIR, "agentic-architect", "8")
await mkdir(privateCourse, { recursive: true })
for (const [pageId, title, text] of [["98001", "Synthetic private fixture", privateText], ["98002", "Synthetic two paragraphs", twoParagraphs]]) {
  await writeFile(path.join(privateCourse, `${createHash("sha256").update(pageId).digest("hex")}.json`), JSON.stringify({
    pageId,
    title,
    text,
    savedAt: "2026-01-01T00:00:00.000Z",
  }))
}

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const tracked = spawnSync("git", ["ls-files", "-z"], { cwd: repo })
if (tracked.status !== 0) throw new Error("Could not verify that the private fixture is absent from git ls-files.")
for (const file of tracked.stdout.toString("utf8").split("\0").filter(Boolean)) {
  const content = await readFile(path.join(repo, file))
  for (const fixtureText of [privateText, ...twoParagraphs.split("\n")]) {
    if (content.includes(Buffer.from(fixtureText))) throw new Error("Synthetic private fixture text must not appear in git ls-files.")
  }
}

async function containsText(directory, text) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      if (await containsText(file, text)) return true
    } else if ((await readFile(file)).includes(Buffer.from(text))) {
      return true
    }
  }
  return false
}

const next = fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url))
const preload = fileURLToPath(new URL("./content-fixture.mjs", import.meta.url))
let child
let stopping = false
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    stopping = true
    child?.kill(signal)
  })
}

function run(args) {
  return new Promise((resolve, reject) => {
    child = spawn(process.execPath, ["--import", preload, next, ...args], { env, stdio: "inherit" })
    child.once("error", reject)
    child.once("exit", (code, signal) => {
      child = undefined
      if (code === 0 || stopping) resolve()
      else reject(new Error(`Next.js ${args[0]} failed: ${signal ?? code}`))
    })
  })
}

try {
  process.env.QUIZ_ROOT = root
  process.env.NIGHT_DIR = env.NIGHT_DIR
  await seedVoice(root, path.join(scratch, "star-exam-voice"))
  // The seeded Night recording must be for the same readings the server will see, private fixture included.
  process.env.QUIZ_PRIVATE_DIR = env.QUIZ_PRIVATE_DIR
  await seedNight()
  if (buildPort === undefined) await run(["build"])
  else await waitForBuild()
  const built = path.join(path.dirname(fileURLToPath(import.meta.url)), "../.next-e2e")
  let leaked = false
  for (const fixtureText of [privateText, ...twoParagraphs.split("\n")]) leaked = leaked || await containsText(built, fixtureText)
  if (leaked) {
    throw new Error("Synthetic private fixture text must not appear in the E2E build output.")
  }
  if (!stopping) {
    await checkPort()
    await run(["start", "-H", "localhost", "-p", String(port)])
  }
} finally {
  await rm(scratch, { recursive: true, force: true })
}
