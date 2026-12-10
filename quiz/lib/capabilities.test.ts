import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import { FEATURES, ITEM_TYPES, NEEDS_TABLE_END, NEEDS_TABLE_START, needsTable, waitingFor, type Need } from "./capabilities.ts"
import { examFromFiles } from "./exam-v2.ts"
import { plainFiles } from "./plain-exam-fixture.ts"
import { testRoot } from "./test-exam.ts"
import { isMissing, noticeFor } from "./unfinished.ts"

const NEEDS: Need[] = ["questions", "study", "glossary", "scenes"]

test("docs/exams.md holds the table the code generates, so the two cannot drift", () => {
  const doc = readFileSync(path.join(testRoot, "docs/exams.md"), "utf8")
  const start = doc.indexOf(NEEDS_TABLE_START)
  const end = doc.indexOf(NEEDS_TABLE_END)
  assert.ok(start >= 0 && end > start, "docs/exams.md has both markers")
  assert.equal(doc.slice(start, end + NEEDS_TABLE_END.length), needsTable())
})

test("every kind of item is played by a feature, every feature names its page, and every content need has a feature", () => {
  for (const type of ITEM_TYPES) assert.ok(FEATURES.some((feature) => feature.plays.includes(type)), `${type} is played by no feature`)
  assert.equal(new Set(FEATURES.map((feature) => feature.path)).size, FEATURES.length)
  for (const need of NEEDS) assert.ok(FEATURES.some((feature) => feature.need === need), `${need} is needed by no feature`)
  for (const feature of FEATURES) assert.ok(feature.needs.trim(), `${feature.name} says what it needs`)
})

// Two made-up exams that hold terms only: no scenes, no written questions. Each feature either works or says what it waits for.
for (const [id, subject] of [["terms-maths", "Maths"], ["terms-history", "History"]] as const) {
  test(`${id}: an exam of terms alone opens every feature, and each feature works or names what it waits for`, () => {
    const files = plainFiles(id, subject)
    files["study.json"] = { sections: [], questions: [] }
    const exam = examFromFiles(files, id, `/scratch/${id}`)
    const results = FEATURES.map((feature) => ({ feature: feature.name, waiting: feature.need !== null && isMissing(feature.need, exam) }))
    assert.deepEqual(results.filter((result) => !result.waiting).map((result) => result.feature), ["Glossary", "Flashcards", "Read Aloud", "Progress"])
    for (const need of NEEDS.filter((need) => isMissing(need, exam))) {
      const said = noticeFor(need, exam)
      assert.equal(said, waitingFor(need))
      assert.match(said ?? "", /^Nothing here yet: .+ needs? .+, and this exam has none\.$/)
    }
    assert.equal(noticeFor("glossary", exam), null, "a glossary with terms waits for nothing")
  })
}

test("an exam's own notice wins over the table's words, and an exam with the content gets none", () => {
  const files = plainFiles("terms-notice", "Maths")
  files["study.json"] = { sections: [], questions: [] }
  files["exam.json"] = { ...(files["exam.json"] as object), homeNotice: "Unfinished: the author is still writing it." }
  const exam = examFromFiles(files, "terms-notice", "/scratch/terms-notice")
  assert.equal(noticeFor("scenes", exam), "Unfinished: the author is still writing it.")
  assert.equal(noticeFor("glossary", exam), null)
})

test("the words for each content need name its features and its file", () => {
  assert.equal(waitingFor("scenes"), "Nothing here yet: Voice quiz needs the scenes in scenes.json, whose terms are in the glossary, and this exam has none.")
  assert.equal(waitingFor("glossary"), "Nothing here yet: Glossary and Flashcards need the entries in glossary.yaml, and this exam has none.")
  assert.equal(waitingFor("questions"), "Nothing here yet: Practice and Test exam need scenes in scenes.json or written questions in study.json, and this exam has none.")
})
