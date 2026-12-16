import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test, { after } from "node:test"
import { SCHEMA_VERSION } from "../../../lib/exam-schema.ts"
import { examFromFiles, isV1Folder, readExamV2, writeFileSet, type FileSet } from "../../../lib/exam-v2.ts"
import { listExams, loadExam } from "../../../lib/exam.ts"
import { testRoot } from "../../../lib/test-exam.ts"
import { migrateExams, migrateInPlace, migrateV1 } from "./migrate.ts"
import { readExamV1 } from "./read-v1.ts"

// The v1 to v2 migrator, proved by a deep-equal: the exam that format v2 loads from the migrated files equals the exam format v1
// loaded. The exams here are made up, two of them, so nothing about one real exam is baked into the proof.
const scratch = mkdtempSync(path.join(tmpdir(), "exam-migrate-"))
after(() => rmSync(scratch, { recursive: true, force: true }))

const GLOSSARY = `# Glossary — Sample

One term per row.

- **SG** — Sample's [study guide](https://example.com/study-guide.pdf), with page
- **Product page** — the product's page

Validated against Google docs: 2026-11-01

## Section 1 — Basics

| Term | Meaning | Guide | Source |
|---|---|---|---|
| Alpha (A) | The first thing. **Exam guide:** Alpha. | 1.1 | SG p.3 |
| Beta | The second thing, also known as Gamma. **Renamed:** Beta => Gamma. | 1.2, 1.3 | Product page |
| Gamma | Formerly called Beta. **Renamed:** Beta => Gamma. | — | (https://example.com/gamma) |
| Delta | The fourth thing | 2.1 | SG p.5–6 |
`

function sampleV1(id: string, options: { reading: boolean }): string {
  const dir = path.join(scratch, id, "exams", id)
  mkdirSync(dir, { recursive: true })
  const put = (name: string, value: string) => writeFileSync(path.join(dir, name), value)
  put(
    "exam.json",
    JSON.stringify({
      id,
      title: `Sample ${id}`,
      certification: `Sample ${id} certification`,
      description: "A made-up exam.",
      keywords: ["sample"],
      unnumberedLabel: "Study guide",
      examPage: "https://example.com/exam",
      examGuide: "https://example.com/guide.pdf",
      learningPath: "https://example.com/path",
      notice: "Unfinished.",
      links: [{ label: "SAMPLE LINK", href: "https://example.com/link" }],
      notAsked: ["Delta"],
      exam: { questions: 20, minutes: 30 },
      reading: options.reading,
      sectionOf: { basics: "1", advanced: "2" },
    }),
  )
  put("glossary.md", GLOSSARY)
  put("sections.md", "- Section 1 (Basics, ~60%)\n- Section 2 (Advanced, ~40%)\n")
  put("terms.txt", "# Terms the guide names\nAlpha (A)\nBeta\n")
  put(
    "scenes.json",
    JSON.stringify([{ id: "first", course: "2", correct: "Alpha (A)", distractors: ["Beta", "Gamma", "Delta"], scene: "A team needs the first thing.", constraint: "Nothing else will do.", guide: "1.1" }]),
  )
  put(
    "study.json",
    JSON.stringify({
      sections: [{ id: "basics", title: "Basics", weight: 60, description: "The basics", topics: [{ id: "intro", title: "Intro", concepts: ["one"], officialDocs: [{ title: "Doc", url: "https://example.com/doc" }] }] }],
      questions: [{ id: "q1", sectionId: "basics", topicId: "intro", question: "Which is first?", options: ["Alpha", "Beta", "Gamma", "Delta"], correctIndex: 0, explanation: "Alpha is first.", whyOthersWrong: ["no", "no", "no"], difficulty: "easy" }],
    }),
  )
  if (options.reading) {
    put(
      "courses.json",
      JSON.stringify({
        path: "https://www.skills.google/paths/1",
        bundleBase: "https://storage.googleapis.com/sample-bucket",
        courses: [{ id: "2", template: "20", title: "Course two", folder: "course-two" }],
        noReading: [{ id: "3", template: "30", title: "Lab", why: "It is a lab." }],
      }),
    )
  }
  return path.join(scratch, id)
}

for (const [id, reading] of [["sample-one", true], ["sample-two", false]] as const) {
  test(`${id}: the exam v2 loads from the migrated files equals the exam v1 loaded`, () => {
    const root = sampleV1(id, { reading })
    const dir = path.join(root, "exams", id)
    assert.equal(isV1Folder(dir), true)
    const before = readExamV1(dir, id)
    assert.deepEqual(examFromFiles(migrateV1(dir, id), id, dir), before)
  })

  test(`${id}: written to disk and read back as a v2 folder, the exam is the same`, () => {
    const root = sampleV1(id, { reading })
    const dir = path.join(root, "exams", id)
    const before = readExamV1(dir, id)
    const out = path.join(scratch, `${id}-v2`, "exams", id)
    writeFileSet(migrateV1(dir, id), out)
    assert.equal(isV1Folder(out), false)
    assert.equal((JSON.parse(readFileSync(path.join(out, "exam.json"), "utf8")) as { schemaVersion: number }).schemaVersion, SCHEMA_VERSION)
    assert.deepEqual(readExamV2(out, id), { ...before, dir: out })
    assert.deepEqual(loadExam(path.join(scratch, `${id}-v2`), id), { ...before, dir: out })
    assert.deepEqual(listExams(path.join(scratch, `${id}-v2`)), [{ id, title: `Sample ${id}`, visibility: "public" }])
  })
}

test("every real exam folder says it is format v2 in its own exam.json, and a real exam still in format v1 migrates to the exam it loads as", () => {
  const exams = listExams(testRoot)
  assert.ok(exams.length > 0)
  for (const { id } of exams) {
    const dir = path.join(testRoot, "exams", id)
    if (isV1Folder(dir)) {
      assert.deepEqual(examFromFiles(migrateV1(dir, id), id, dir), readExamV1(dir, id), id)
    } else {
      assert.equal((JSON.parse(readFileSync(path.join(dir, "exam.json"), "utf8")) as { schemaVersion: number }).schemaVersion, SCHEMA_VERSION, id)
    }
  }
})

test("the sample glossary keeps its renames, its exam-guide name, its sources and its validation day", () => {
  const root = sampleV1("sample-glossary", { reading: false })
  const dir = path.join(root, "exams", "sample-glossary")
  const glossary = examFromFiles(migrateV1(dir, "sample-glossary"), "sample-glossary", dir).glossary
  assert.equal(glossary.ok, true)
  if (!glossary.ok) return
  assert.deepEqual(glossary.glossary.renames, [{ oldName: "Beta", newName: "Gamma" }])
  assert.deepEqual(glossary.glossary.examNames, ["Alpha"])
  assert.equal(glossary.glossary.namesChecked, "2026-11-01")
  const urls = glossary.glossary.terms.map((term) => term.sourceUrl)
  assert.equal(urls[2], "https://example.com/gamma")
  assert.equal(urls[0], urls[3], "SG with a page and with a page range name the same source")
  assert.notEqual(urls[0], "")
})

function v2Files(id: string): FileSet {
  const root = sampleV1(`${id}-src`, { reading: true })
  return migrateV1(path.join(root, "exams", `${id}-src`), `${id}-src`)
}

test("a v2 file that breaks the schema is refused with the file and the place named", () => {
  const files = v2Files("broken")
  const id = "broken-src"
  const dir = scratch
  const bad = (change: (copy: FileSet) => void) => {
    const copy = structuredClone(files)
    change(copy)
    return () => examFromFiles(copy, id, dir)
  }
  assert.throws(bad((copy) => { delete (copy["exam.json"] as Record<string, unknown>).practice }), /Exam broken-src: exam\.json practice/)
  assert.throws(bad((copy) => { (copy["exam.json"] as Record<string, unknown>).visibility = "secret" }), /exam\.json visibility/)
  assert.throws(bad((copy) => { (copy["exam.json"] as Record<string, unknown>).id = "other" }), /id is "other", the folder is "broken-src"/)
  assert.throws(bad((copy) => { (copy["exam.json"] as Record<string, unknown>).surprise = 1 }), /exam\.json/)
  assert.throws(bad((copy) => { ((copy["exam.json"] as { certification: Record<string, unknown> }).certification).examPage = "javascript:alert(1)" }), /exam\.json certification\.examPage: must be an https address/)
  assert.throws(bad((copy) => { delete ((copy["exam.json"] as { certification: Record<string, unknown> }).certification).name }), /exam\.json certification\.name/)
  assert.throws(bad((copy) => { ((copy["study.json"] as { questions: { correctIndex: number }[] }).questions[0] as { correctIndex: number }).correctIndex = 9 }), /study\.json questions\.0: correctIndex is past the last option/)
  assert.throws(bad((copy) => { ((copy["scenes.json"] as { distractors: string[] }[])[0] as { distractors: string[] }).distractors = ["one"] }), /scenes\.json 0\.distractors/)
  assert.throws(bad((copy) => { ((copy["scenes.json"] as { distractors: string[] }[])[0] as { distractors: string[] }).distractors = ["a", "b", "c", "d", "e", "f"] }), /scenes\.json 0\.distractors/)
  assert.throws(bad((copy) => { copy["glossary.yaml"] = "entries:\n  - term: Alpha\n    meaning: ''\n    source: SG\n" }), /glossary\.yaml entries\.0\.meaning/)
  assert.throws(bad((copy) => { copy["glossary.yaml"] = "entries: [unclosed" }), /Exam broken-src: glossary\.yaml:/)
  assert.throws(bad((copy) => { (copy["sections.json"] as { id: string }[])[0]!.id = "one" }), /sections\.json 0\.id/)
  assert.throws(bad((copy) => { (copy["sections.json"] as { weight?: number }[])[0]!.weight = undefined }), /give every section a weight or none/)
  assert.throws(bad((copy) => { (copy["sources.json"] as { url: string }[])[0]!.url = "http://insecure.example.com" }), /sources\.json 0\.url: must be an https address/)
  assert.throws(bad((copy) => { (copy["sources.json"] as unknown[]).push(structuredClone((copy["sources.json"] as unknown[])[0])) }), /sources\.json: a source id repeats/)
  assert.throws(bad((copy) => { (copy["exam.json"] as { links: { href: string }[] }).links[0]!.href = "ftp://example.com" }), /exam\.json links\.0\.href/)
})

test("a v2 exam with no weights splits the exam equally, and a missing file is named", () => {
  const files = v2Files("equal")
  const id = "equal-src"
  const noWeights = structuredClone(files)
  for (const section of noWeights["sections.json"] as { weight?: number }[]) delete section.weight
  assert.deepEqual(examFromFiles(noWeights, id, scratch).sections.map((section) => section.weight), [50, 50])
  const dir = path.join(scratch, "half", "exams", id)
  writeFileSet(files, dir)
  rmSync(path.join(dir, "sources.json"))
  assert.throws(() => readExamV2(dir, id), /Exam equal-src has no sources\.json/)
  writeFileSync(path.join(dir, "sources.json"), "{ not json")
  assert.throws(() => readExamV2(dir, id), /sources\.json is not valid JSON/)
  assert.equal(readFileSync(path.join(dir, "terms.txt"), "utf8"), files["terms.txt"])
})

test("a v2 exam is refused when its section weights do not add up to 100, two section ids are the same number, or an explanation count does not match the wrong options", () => {
  const files = v2Files("rules")
  const id = "rules-src"
  const bad = (change: (copy: FileSet) => void) => {
    const copy = structuredClone(files)
    change(copy)
    return () => examFromFiles(copy, id, scratch)
  }
  assert.doesNotThrow(bad(() => undefined))
  assert.throws(bad((copy) => { for (const section of copy["sections.json"] as { weight?: number }[]) section.weight = 30 }), /sections\.json: the weights add up to 60, not 100/)
  assert.throws(bad((copy) => { (copy["sections.json"] as { id: string }[])[0]!.id = "01" }), /sections\.json 0\.id/)
  assert.throws(bad((copy) => { ((copy["study.json"] as { questions: { whyOthersWrong: string[] }[] }).questions[0] as { whyOthersWrong: string[] }).whyOthersWrong = [] }), /study\.json questions\.0: whyOthersWrong must explain each wrong option once/)
})

test("a migration that stops half way leaves no exam.json, so the folder is still format 1 and can be migrated again", () => {
  const files = v2Files("halfway")
  const dir = path.join(scratch, "halfway-root", "exams", "halfway-src")
  // A folder where terms.txt must go makes the write stop after the files before it.
  mkdirSync(path.join(dir, "terms.txt"), { recursive: true })
  assert.throws(() => writeFileSet(files, dir))
  assert.equal(existsSync(path.join(dir, "exam.json")), false)
})

test("a v2 exam is listed only under the folder its exam.json names, and a private exam inside exams/ is neither listed nor loaded", () => {
  const files = v2Files("listed")
  const root = path.join(scratch, "listed-root")
  writeFileSet(files, path.join(root, "exams", "listed-src"))
  writeFileSet(files, path.join(root, "exams", "other-folder"))
  const priv = structuredClone(files)
  ;(priv["exam.json"] as Record<string, unknown>).id = "private-src"
  ;(priv["exam.json"] as Record<string, unknown>).visibility = "private"
  writeFileSet(priv, path.join(root, "exams", "private-src"))
  assert.deepEqual(listExams(root).map((exam) => exam.id), ["listed-src"])
  assert.throws(() => loadExam(root, "other-folder"), /exam\.json id is "listed-src", the folder is "other-folder"/)
  assert.throws(() => loadExam(root, "private-src"), /private/)
})

for (const [id, reading] of [["sample-one", true], ["sample-two", false]] as const) {
  test(`${id}: the loader refuses a format 1 folder and names the command, and the command upgrades it in place`, () => {
    const root = sampleV1(`${id}-upgrade`, { reading })
    const name = `${id}-upgrade`
    const dir = path.join(root, "exams", name)
    const before = readExamV1(dir, name)
    assert.throws(() => loadExam(root, name), new RegExp(`Exam ${name} is in format 1.*pnpm exam:migrate ${name}`))
    assert.deepEqual(listExams(root), [], "a format 1 folder is not listed")
    migrateInPlace(dir, name)
    assert.equal(isV1Folder(dir), false)
    for (const old of ["glossary.md", "sections.md", "courses.json"]) assert.equal(existsSync(path.join(dir, old)), false, `${old} is removed`)
    assert.deepEqual(loadExam(root, name), before)
    assert.deepEqual(listExams(root).map((exam) => exam.id), [name])
  })
}

test("an upgrade that fails leaves the folder as it was", () => {
  const root = sampleV1("sample-broken", { reading: false })
  const dir = path.join(root, "exams", "sample-broken")
  writeFileSync(path.join(dir, "scenes.json"), "not json")
  assert.throws(() => migrateInPlace(dir, "sample-broken"))
  assert.equal(isV1Folder(dir), true)
  assert.equal(existsSync(path.join(dir, "glossary.md")), true)
  assert.equal(existsSync(path.join(dir, "glossary.yaml")), false)
})

test("an upgrade whose result does not read as a format 2 exam leaves the folder as it was, with no copy beside it", () => {
  const root = sampleV1("sample-unread", { reading: false })
  const dir = path.join(root, "exams", "sample-unread")
  const before = readdirSync(dir).sort()
  assert.throws(() => migrateInPlace(dir, "sample-unread", (staged) => writeFileSync(path.join(staged, "exam.json"), "{ not json")))
  assert.equal(isV1Folder(dir), true)
  assert.deepEqual(readdirSync(dir).sort(), before)
  assert.deepEqual(readdirSync(path.join(root, "exams")), ["sample-unread"])
})

test("exam:migrate upgrades the exams named, or every format 1 exam when none is named, and says which were already format 2", () => {
  const first = sampleV1("sample-first", { reading: false })
  // A second exam and an exam already in format 2, in the same exams folder.
  const second = sampleV1("sample-second", { reading: false })
  cpSync(path.join(second, "exams", "sample-second"), path.join(first, "exams", "sample-second"), { recursive: true })
  writeFileSet(v2Files("sample-done"), path.join(first, "exams", "sample-done"))
  assert.deepEqual(migrateExams(first, ["sample-done"]), [{ id: "sample-done", migrated: false }])
  assert.deepEqual(migrateExams(first, []), [{ id: "sample-first", migrated: true }, { id: "sample-second", migrated: true }])
  assert.deepEqual(migrateExams(first, []), [], "nothing is left in format 1")
  assert.throws(() => migrateExams(first, ["sample-missing"]), /Exam sample-missing has no folder/)
  // A name is an exam id, never a path: the folder it names is rewritten and its old files removed.
  const outside = sampleV1("sample-outside", { reading: false })
  cpSync(path.join(outside, "exams", "sample-outside"), path.join(first, "stray"), { recursive: true })
  for (const name of ["../stray", "..", "/tmp", "Sample", "a/b"]) {
    assert.throws(() => migrateExams(first, [name]), /is not an exam name/, name)
  }
  assert.equal(isV1Folder(path.join(first, "stray")), true, "a refused name changed nothing")
})

test("exam:migrate refuses an option it does not know, and upgrades nothing", () => {
  const root = sampleV1("sample-flag", { reading: false })
  const dir = path.join(root, "exams", "sample-flag")
  const run = spawnSync(process.execPath, [path.join(testRoot, "quiz/scripts/exam-migrate.mts"), "--bogus"], { encoding: "utf8", env: { ...process.env, QUIZ_ROOT: root } })
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /not an option exam:migrate knows/)
  assert.equal(isV1Folder(dir), true)
})

test("an upgrade refuses a folder that holds a linked file, so no file outside the exam is written through it", () => {
  const root = sampleV1("sample-linked", { reading: false })
  const dir = path.join(root, "exams", "sample-linked")
  const outside = path.join(scratch, "sample-linked", "outside.json")
  writeFileSync(outside, "outside the exam")
  symlinkSync(outside, path.join(dir, "sources.json"))
  const before = readdirSync(dir).sort()
  assert.throws(() => migrateInPlace(dir, "sample-linked"), /must not contain linked files/)
  assert.equal(readFileSync(outside, "utf8"), "outside the exam")
  assert.deepEqual(readdirSync(dir).sort(), before)
  assert.deepEqual(readdirSync(path.join(root, "exams")), ["sample-linked"])
})

test("an upgrade never deletes a folder that already carries its staging name", () => {
  const root = sampleV1("sample-staged", { reading: false })
  const dir = path.join(root, "exams", "sample-staged")
  mkdirSync(`${dir}.migrating`)
  writeFileSync(path.join(`${dir}.migrating`, "keep.txt"), "someone else's data")
  migrateInPlace(dir, "sample-staged")
  assert.equal(readFileSync(path.join(`${dir}.migrating`, "keep.txt"), "utf8"), "someone else's data")
  assert.equal(isV1Folder(dir), false)
  assert.deepEqual(readdirSync(path.join(root, "exams")).sort(), ["sample-staged", "sample-staged.migrating"])
})
