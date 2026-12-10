import assert from "node:assert/strict"
import test from "node:test"
import { examFromFiles } from "./exam-v2.ts"
import { examResume, practicePlace } from "./resume.ts"
import { quizQuestions } from "./questions.ts"
import { itemsFromGlossary } from "./round.ts"
import { optionLetter, questionClips } from "./score.ts"
import { plainFiles } from "./plain-exam-fixture.ts"

// A made-up exam whose glossary has seven terms and whose two scenes have the fewest and the most wrong options a scene may have.
function exam(id: string, subject: string) {
  const files = plainFiles(id, subject)
  const names = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf"]
  files["glossary.yaml"] = `entries:\n${names.map((term) => `  - term: ${term}\n    meaning: What ${term} means in ${subject}.\n    source: N\n`).join("")}`
  files["terms.txt"] = `${names.join("\n")}\n`
  files["scenes.json"] = [
    { id: "two-wrong", correct: "Alpha", distractors: ["Bravo", "Charlie"], scene: "A learner meets a first situation.", constraint: "It must be the first." },
    { id: "five-wrong", correct: "Delta", distractors: ["Alpha", "Bravo", "Charlie", "Echo", "Foxtrot"], scene: "A learner meets a second situation.", constraint: "It must be the fourth." },
  ]
  return examFromFiles(files, id, `/scratch/${id}`)
}

for (const [id, subject] of [["scene-maths", "Maths"], ["scene-history", "History"]] as const) {
  test(`${id}: a scene with two and a scene with five wrong options become questions of three and six options, the right one among them`, () => {
    const made = exam(id, subject)
    assert.ok(made.glossary.ok)
    if (!made.glossary.ok) return
    const items = itemsFromGlossary(made.glossary.glossary, made.scenes)
    assert.deepEqual(items.map((item) => item.options.length), [3, 6])
    for (const item of items) {
      assert.ok(item.correctIndex >= 0 && item.correctIndex < item.options.length)
      assert.equal(new Set(item.options).size, item.options.length, `${item.id}: no option repeats`)
      assert.equal(item.wrong?.length, item.options.length - 1, `${item.id}: one reason per wrong option`)
    }
    const questions = quizQuestions(made.glossary.glossary, items, { questions: [], sectionOf: {} })
    assert.deepEqual(questions.map((question) => [question.options.length, question.whyOthersWrong.length]), [[3, 2], [6, 5]])
  })

  test(`${id}: a scene with one wrong option, or with six, is refused and the error names the scene file`, () => {
    for (const distractors of [["Bravo"], ["Bravo", "Charlie", "Echo", "Foxtrot", "Golf", "Alpha2"]]) {
      const files = plainFiles(id, subject)
      files["scenes.json"] = [{ id: "bad-count", correct: "Alpha", distractors, scene: "A learner meets a situation.", constraint: "It must be the first." }]
      assert.throws(() => examFromFiles(files, id, `/scratch/${id}`), /scenes\.json[^;]*distractors/, `${distractors.length} wrong options`)
    }
  })

  test(`${id}: the voice says a letter and a name for every option, whatever their number`, () => {
    for (const count of [3, 6]) {
      const options = Array.from({ length: count }, (_, index) => `Option ${index}`)
      const clips = questionClips("A situation.", options)
      assert.equal(clips.length, 1 + 2 * count)
      assert.deepEqual(clips.filter((clip) => clip.offset === 0 && clip.part > 0).map((clip) => clip.text), options.map((_, index) => `${optionLetter(index)}.`))
      assert.equal(clips.at(-1)?.pauseAfter, 0, "no pause after the last option")
    }
  })
}

test("a saved place keeps the sixth option's choice, which the last version dropped past the fourth", () => {
  const picked = { "five-wrong": 5, "two-wrong": 2 }
  assert.deepEqual(practicePlace(["two-wrong", "five-wrong"], { id: "five-wrong", picked }).picked, picked)
  const now = Date.now()
  const saved = examResume({ ids: ["two-wrong", "five-wrong"], answers: picked, flagged: [], index: 0, state: "active", startedAt: now, endsAt: now + 60_000 }, new Set(["two-wrong", "five-wrong"]))
  assert.deepEqual(saved?.answers, picked)
})
