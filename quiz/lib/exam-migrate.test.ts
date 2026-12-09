import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test, { after } from "node:test"
import { SCHEMA_VERSION } from "./exam-schema.ts"
import { examFromFiles, readExamV2, type FileSet } from "./exam-v2.ts"
import { isV1Folder, migrateV1, writeFileSet } from "./exam-migrate.ts"
import { listExams, loadExam } from "./exam.ts"
import { testRoot } from "./test-exam.ts"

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
    const before = loadExam(root, id)
    assert.deepEqual(examFromFiles(migrateV1(dir, id), id, dir), before)
  })

  test(`${id}: written to disk and read back as a v2 folder, the exam is the same`, () => {
    const root = sampleV1(id, { reading })
    const dir = path.join(root, "exams", id)
    const before = loadExam(root, id)
    const out = path.join(scratch, `${id}-v2`, "exams", id)
    writeFileSet(migrateV1(dir, id), out)
    assert.equal(isV1Folder(out), false)
    assert.equal((JSON.parse(readFileSync(path.join(out, "exam.json"), "utf8")) as { schemaVersion: number }).schemaVersion, SCHEMA_VERSION)
    assert.deepEqual(readExamV2(out, id), { ...before, dir: out })
    assert.deepEqual(loadExam(path.join(scratch, `${id}-v2`), id), { ...before, dir: out })
    assert.deepEqual(listExams(path.join(scratch, `${id}-v2`)), [{ id, title: `Sample ${id}` }])
  })
}

test("the real exams still in format v1 migrate to the exam they load as", () => {
  for (const { id } of listExams(testRoot)) {
    const dir = path.join(testRoot, "exams", id)
    if (!isV1Folder(dir)) continue
    assert.deepEqual(examFromFiles(migrateV1(dir, id), id, dir), loadExam(testRoot, id), id)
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
  assert.throws(bad((copy) => { ((copy["scenes.json"] as { distractors: string[] }[])[0] as { distractors: string[] }).distractors = ["one", "two"] }), /scenes\.json 0\.distractors/)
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
