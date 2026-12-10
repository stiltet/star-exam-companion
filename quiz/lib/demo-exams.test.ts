import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { demoExamList } from "./demo-list.ts"
import { demoExams } from "./static-demo.ts"

test("the demo links the default exam at the site root and every other exam under its own name", () => {
  const exams = demoExams("generative-ai-leader=Generative AI Leader;agentic-architect=Professional Agentic Architect", "/star-exam-companion", "generative-ai-leader", "agentic-architect")
  assert.deepEqual(exams.map((exam) => [exam.id, exam.href, exam.current]), [
    ["generative-ai-leader", "/star-exam-companion/", false],
    ["agentic-architect", "/star-exam-companion/agentic-architect/", true],
  ])
  assert.equal(exams[1]?.title, "Professional Agentic Architect")
})

test("a local build, which sets no exams, lists none", () => {
  assert.deepEqual(demoExams("", "", "", ""), [])
})

// The build hands the list of exams to every exam's build as "id=Title" pairs joined by ";", read from the exams' own exam.json files.
test("a title with a semicolon, an equals sign, a percent sign or accents reaches the demo as written, and the build script's own command prints the same list", (t) => {
  const scratch = mkdtempSync(path.join(tmpdir(), "demo-list-"))
  t.after(() => rmSync(scratch, { recursive: true, force: true }))
  const titles: Record<string, string> = { "first-exam": "Maths; part 1 = basics, 100% sure", "second-exam": "Géographie" }
  for (const [id, title] of Object.entries(titles)) {
    mkdirSync(path.join(scratch, id), { recursive: true })
    writeFileSync(path.join(scratch, id, "exam.json"), JSON.stringify({ id, title, visibility: "public" }))
  }
  mkdirSync(path.join(scratch, "not-an-exam"))
  const list = demoExamList(scratch)
  assert.equal(list.split(";").length, 2, "the semicolon of a title does not split the list")
  const read = demoExams(list, "", "first-exam", "second-exam")
  assert.deepEqual(read.map((exam) => [exam.id, exam.title]), [["first-exam", titles["first-exam"]], ["second-exam", "Géographie"]])
  const script = spawnSync(process.execPath, [path.join(import.meta.dirname, "demo-list.ts"), scratch], { encoding: "utf8" })
  assert.equal(script.status, 0)
  assert.equal(script.stdout, list)
  writeFileSync(path.join(scratch, "second-exam", "exam.json"), JSON.stringify({ id: "second-exam", visibility: "public" }))
  assert.throws(() => demoExamList(scratch), /second-exam\/exam\.json has no title/)
  const failed = spawnSync(process.execPath, [path.join(import.meta.dirname, "demo-list.ts"), scratch], { encoding: "utf8" })
  assert.notEqual(failed.status, 0)
})

test("the demo list holds public exams under a valid id only, and names the file of an exam.json it cannot read", (t) => {
  const scratch = mkdtempSync(path.join(tmpdir(), "demo-list-"))
  t.after(() => rmSync(scratch, { recursive: true, force: true }))
  const make = (folder: string, json: string) => {
    mkdirSync(path.join(scratch, folder), { recursive: true })
    writeFileSync(path.join(scratch, folder, "exam.json"), json)
  }
  make("open-exam", JSON.stringify({ id: "open-exam", title: "Open", visibility: "public" }))
  make("closed-exam", JSON.stringify({ id: "closed-exam", title: "Closed", visibility: "private" }))
  make("Not_An_Id", JSON.stringify({ title: "Odd", visibility: "public" }))
  make("exams", JSON.stringify({ title: "Store", visibility: "public" }))
  assert.equal(demoExamList(scratch), "open-exam=Open", "a private exam, a folder that is no exam id and the private store folder are not listed")
  make("broken-exam", "{ not json")
  assert.throws(() => demoExamList(scratch), /exams\/broken-exam\/exam\.json is not valid JSON/)
  make("broken-exam", "null")
  assert.throws(() => demoExamList(scratch), /exams\/broken-exam\/exam\.json is not valid JSON/, "a file holding null is named too")
  make("broken-exam", JSON.stringify({ id: "another-exam", title: "Mixed up", visibility: "public" }))
  assert.throws(() => demoExamList(scratch), /exams\/broken-exam\/exam\.json has id "another-exam", but the folder is "broken-exam"/)
})

test("the scripts that run only as a command still run when started through a symbolic link", (t) => {
  const scratch = mkdtempSync(path.join(tmpdir(), "demo-list-"))
  t.after(() => rmSync(scratch, { recursive: true, force: true }))
  mkdirSync(path.join(scratch, "only-exam"))
  writeFileSync(path.join(scratch, "only-exam", "exam.json"), JSON.stringify({ id: "only-exam", title: "Only", visibility: "public" }))
  const link = path.join(scratch, "linked-demo-list.ts")
  symlinkSync(path.join(import.meta.dirname, "demo-list.ts"), link)
  const run = spawnSync(process.execPath, [link, scratch], { encoding: "utf8" })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(run.stdout, "only-exam=Only")
})
