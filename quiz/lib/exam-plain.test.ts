import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test, { after } from "node:test"
import { writeFileSet } from "./exam-migrate.ts"
import { examFromFiles, type FileSet } from "./exam-v2.ts"
import { listExams } from "./exam.ts"

const scratch = mkdtempSync(path.join(tmpdir(), "exam-plain-"))
after(() => rmSync(scratch, { recursive: true, force: true }))

// An exam that is not a certification: no certification block, no vendor, no section weights and nothing to read aloud. The exams
// are made up, two of them with different subjects, so nothing a real exam holds is baked into the proof.
function plainFiles(id: string, subject: string): FileSet {
  return {
    "exam.json": {
      schemaVersion: 2,
      id,
      title: `${subject} basics`,
      description: `A made-up ${subject} exam.`,
      language: "en",
      kind: "school",
      visibility: "public",
      officialSources: "The teacher's own notes.",
      unnumberedLabel: "Notes",
      links: [],
      practice: { questions: 5, minutes: 10 },
    },
    "sections.json": [{ id: "1", title: "One", studySections: ["one"] }, { id: "2", title: "Two", studySections: [] }],
    "sources.json": [{ id: "N", title: "Notes", url: "https://example.com/notes" }],
    "glossary.yaml": "entries:\n  - term: Alpha\n    meaning: The first.\n    source: N\n",
    "scenes.json": [],
    "study.json": { sections: [{ id: "one", title: "One", weight: 100, description: "The first section.", topics: [] }], questions: [] },
    "terms.txt": "Alpha\n",
  }
}

for (const [id, subject] of [["plain-maths", "Maths"], ["plain-history", "History"]] as const) {
  test(`${id}: an exam with no certification, vendor or reading loads and names no official pages`, () => {
    const exam = examFromFiles(plainFiles(id, subject), id, `/scratch/${id}`)
    assert.equal(exam.meta.title, `${subject} basics`)
    assert.equal(exam.meta.certification, `${subject} basics`)
    assert.equal(exam.meta.vendor, undefined)
    assert.equal(exam.meta.examPage, undefined)
    assert.equal(exam.meta.examGuide, undefined)
    assert.equal(exam.meta.learningPath, undefined)
    assert.equal(exam.meta.reading, false)
    assert.deepEqual(exam.courses, [])
    assert.deepEqual(exam.noReading, [])
  })

  test(`${id}: sections with no weights share the exam equally`, () => {
    const exam = examFromFiles(plainFiles(id, subject), id, `/scratch/${id}`)
    assert.deepEqual(exam.sections.map((section) => section.weight), [50, 50])
  })
}

test("a certification block gives the exam its pages", () => {
  const files = plainFiles("plain-maths", "Maths")
  const json = { ...(files["exam.json"] as object), certification: { name: "Maths certificate", examPage: "https://example.com/exam", examGuide: "https://example.com/guide", learningPath: "https://example.com/path" } }
  const exam = examFromFiles({ ...files, "exam.json": json }, "plain-maths", "/scratch/plain-maths")
  assert.equal(exam.meta.certification, "Maths certificate")
  assert.equal(exam.meta.examPage, "https://example.com/exam")
  assert.equal(exam.meta.examGuide, "https://example.com/guide")
  assert.equal(exam.meta.learningPath, "https://example.com/path")
})

test("the exam list carries an exam's achievement and leaves it out for an exam without one", () => {
  const withAward = plainFiles("plain-maths", "Maths")
  withAward["exam.json"] = { ...(withAward["exam.json"] as object), achievement: { issuer: "The board", result: "Passed June 2026" } }
  writeFileSet(withAward, path.join(scratch, "exams", "plain-maths"))
  writeFileSet(plainFiles("plain-history", "History"), path.join(scratch, "exams", "plain-history"))
  assert.deepEqual(listExams(scratch), [
    { id: "plain-history", title: "History basics" },
    { id: "plain-maths", title: "Maths basics", achievement: { issuer: "The board", result: "Passed June 2026" } },
  ])
})
