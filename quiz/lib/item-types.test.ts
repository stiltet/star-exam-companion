import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test, { after } from "node:test"
import { examHistory, flashcardProgress, modeLines, practiceProgress } from "./progress.ts"
import { voiceProgress } from "./learn.ts"
import { loadPlay, readScores, scoresFile } from "./load.ts"
import { practiceItems, writtenPool } from "./questions.ts"
import { postScores } from "./scores-route.ts"
import { writeFileSet } from "./exam-v2.ts"
import { plainFiles } from "./plain-exam-fixture.ts"

// Each kind of item, answered right and then wrong, on two made-up exams: the scene (Voice quiz), the written question or mcq (Practice and the
// Test exam) and the recall item (the Flashcards). For each, the score the answer gets, the line the server saves and what Progress shows.
const scratch = mkdtempSync(path.join(tmpdir(), "item-types-"))
const saved = { root: process.env.QUIZ_ROOT, exam: process.env.QUIZ_EXAM, setting: process.env.QUIZ_EXAM_SETTING_FILE, scores: process.env.QUIZ_SCORES_FILE, dir: process.env.QUIZ_SCORES_DIR }
after(() => {
  for (const [key, value] of [["QUIZ_ROOT", saved.root], ["QUIZ_EXAM", saved.exam], ["QUIZ_EXAM_SETTING_FILE", saved.setting], ["QUIZ_SCORES_FILE", saved.scores], ["QUIZ_SCORES_DIR", saved.dir]] as const) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  rmSync(scratch, { recursive: true, force: true })
})

function make(id: string, subject: string): void {
  const files = plainFiles(id, subject)
  const terms = ["Alpha", "Bravo", "Charlie", "Delta"]
  files["glossary.yaml"] = `entries:\n${terms.map((term) => `  - term: ${term}\n    meaning: What ${term} means in ${subject}.\n    source: N\n`).join("")}`
  files["terms.txt"] = `${terms.join("\n")}\n`
  files["scenes.json"] = [{ id: "the-scene", correct: "Alpha", distractors: ["Bravo", "Charlie"], scene: "A learner meets a situation.", constraint: "It must be the first." }]
  files["study.json"] = {
    sections: [{ id: "one", title: "One", weight: 100, description: "The first section.", topics: [{ id: "topic", title: "A topic" }] }],
    questions: [{
      id: "the-question", sectionId: "one", topicId: "topic", question: `Which is first in ${subject}?`, options: ["Second", "First", "Third", "Fourth", "Fifth"], correctIndex: 1,
      explanation: "The first is first.", whyOthersWrong: ["Not second.", "Not third.", "Not fourth.", "Not fifth."], difficulty: "easy",
    }],
  }
  writeFileSet(files, path.join(scratch, id, "exams", id))
}

let counter = 0
const line = (mode: string, asked: string[], missed: string[], extra: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`, at: new Date().toISOString(), mode, asked, missed, ...extra,
})
async function send(id: string, lines: object[]): Promise<void> {
  const response = await postScores(new Request("http://localhost/api/scores", {
    method: "POST",
    headers: { host: "localhost", origin: "http://localhost", "content-type": "application/json", "x-quiz-exam": id },
    body: JSON.stringify({ answers: lines }),
  }))
  assert.equal(response.status, 200)
  const body = await response.json() as { stored: string[]; rejected: string[]; reasons: Record<string, string> }
  assert.deepEqual(body.rejected, [], JSON.stringify(body.reasons))
  assert.equal(body.stored.length, lines.length)
}

for (const [id, subject] of [["items-maths", "Maths"], ["items-history", "History"]] as const) {
  test(`${id}: a scene, a written question and a recall item are each answered right and wrong, saved and shown in Progress`, async () => {
    make(id, subject)
    const root = path.join(scratch, id)
    mkdirSync(path.join(scratch, `${id}-scores`), { recursive: true })
    process.env.QUIZ_ROOT = root
    process.env.QUIZ_EXAM = id
    process.env.QUIZ_EXAM_SETTING_FILE = path.join(scratch, "none.json")
    process.env.QUIZ_SCORES_DIR = path.join(scratch, `${id}-scores`)
    delete process.env.QUIZ_SCORES_FILE

    const play = loadPlay()
    assert.ok(play.ok)
    if (!play.ok) return
    const sections = [{ id: 0, title: "None", weight: 100 }]
    const scene = play.items.find((item) => item.id === "the-scene")!
    assert.equal(scene.options.length, 3, "a scene of two wrong options is a question of three")

    // Scene, in the Voice quiz: right, then wrong. The latest answer decides.
    await send(id, [line("round", ["the-scene"], [])])
    let lines = readScores(scoresFile(root, id)).lines
    assert.deepEqual(voiceProgress(play.items, modeLines(lines, "round"), [{ id: 0, title: "None", weight: 100 }], () => true), { total: 1, asked: 1, correct: 1, sections: [{ id: 0, title: "None", weight: 100, total: 1, asked: 1, correct: 1 }] })
    await send(id, [line("round", ["the-scene"], ["the-scene"])])
    lines = readScores(scoresFile(root, id)).lines
    assert.deepEqual(modeLines(lines, "round").map((saved) => [saved.asked, saved.missed]), [[["the-scene"], []], [["the-scene"], ["the-scene"]]])
    assert.equal(voiceProgress(play.items, modeLines(lines, "round"), sections, () => true).correct, 0)

    // Written question (mcq) in Practice: right, then wrong, counted among Practice's items.
    const items = practiceItems(play.items, writtenPool({ questions: play.exam.study.questions, sectionOf: play.exam.meta.sectionOf }))
    assert.deepEqual(items.map((item) => item.id).sort(), ["the-question", "the-scene"])
    await send(id, [line("practice", ["the-question"], [])])
    lines = readScores(scoresFile(root, id)).lines
    assert.equal(practiceProgress(items.map((item) => ({ ...item, section: 0 })), lines, sections).correct, 1)
    await send(id, [line("practice", ["the-question"], ["the-question"])])
    lines = readScores(scoresFile(root, id)).lines
    assert.equal(practiceProgress(items.map((item) => ({ ...item, section: 0 })), lines, sections).correct, 0)

    // The same question in a Test exam: the chosen option is saved, the fifth of five (the wrong one), and the result is listed.
    await send(id, [line("exam", ["the-question", "the-scene"], ["the-question"], { seconds: 90, answers: { "the-question": 4, "the-scene": scene.correctIndex }, flagged: [] })])
    lines = readScores(scoresFile(root, id)).lines
    const [result] = examHistory(lines)
    assert.ok(result)
    assert.deepEqual(modeLines(lines, "exam")[0]?.answers, { "the-question": 4, "the-scene": scene.correctIndex })
    assert.equal(modeLines(lines, "exam")[0]?.missed.length, 1)

    // Recall item in the Flashcards: known, then not known.
    const terms = play.glossary.terms.map((term) => term.term)
    await send(id, [line("flashcard", ["Alpha"], [])])
    assert.deepEqual(flashcardProgress(terms, readScores(scoresFile(root, id)).lines), { total: 4, marked: 1, known: 1 })
    await send(id, [line("flashcard", ["Alpha"], ["Alpha"])])
    assert.deepEqual(flashcardProgress(terms, readScores(scoresFile(root, id)).lines), { total: 4, marked: 1, known: 0 })

    // An answer to an item the exam does not hold is refused, whatever its kind.
    const response = await postScores(new Request("http://localhost/api/scores", {
      method: "POST",
      headers: { host: "localhost", origin: "http://localhost", "content-type": "application/json", "x-quiz-exam": id },
      body: JSON.stringify({ answers: [line("practice", ["no-such-item"], [])] }),
    }))
    assert.deepEqual(((await response.json()) as { rejected: string[] }).rejected.length, 1)
  })
}
