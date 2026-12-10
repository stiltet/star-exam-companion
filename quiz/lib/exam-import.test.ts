import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test, { type TestContext } from "node:test"
import { loadPlay } from "./load.ts"
import { listExams, loadExam } from "./exam.ts"
import { checkExamFolder, checkExams, loaderProblems } from "./exam-check.ts"
import { csvLines, csvRows, importExam, newExam, parseCsv, parseMarkdown, type Basics } from "./exam-import.ts"
import { sourceRuleProblems } from "./exam-move.ts"
import { writeFileSet } from "./exam-v2.ts"
import { plainFiles } from "./plain-exam-fixture.ts"
import { parseFlags } from "./flags.ts"
import { testRoot } from "./test-exam.ts"
import { isMissing, noticeFor } from "./unfinished.ts"

// exam:new, exam:check and exam:import, on two made-up exams of different subjects, in a scratch repo and a scratch private store.
function world(t: TestContext) {
  const scratch = mkdtempSync(path.join(tmpdir(), "exam-import-"))
  const repo = path.join(scratch, "repo")
  const store = path.join(scratch, "store")
  mkdirSync(repo, { recursive: true })
  const saved = { dir: process.env.QUIZ_PRIVATE_DIR, demo: process.env.NEXT_PUBLIC_DEMO_ROOT, root: process.env.QUIZ_ROOT, exam: process.env.QUIZ_EXAM, setting: process.env.QUIZ_EXAM_SETTING_FILE }
  process.env.QUIZ_PRIVATE_DIR = store
  delete process.env.NEXT_PUBLIC_DEMO_ROOT
  t.after(() => {
    for (const [key, value] of [["QUIZ_PRIVATE_DIR", saved.dir], ["NEXT_PUBLIC_DEMO_ROOT", saved.demo], ["QUIZ_ROOT", saved.root], ["QUIZ_EXAM", saved.exam], ["QUIZ_EXAM_SETTING_FILE", saved.setting]] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    rmSync(scratch, { recursive: true, force: true })
  })
  const write = (name: string, text: string): string => {
    const file = path.join(scratch, name)
    writeFileSync(file, text)
    return file
  }
  return { scratch, repo, store, write }
}

const basics = (id: string, subject: string, visibility: "public" | "private" = "private"): Basics => ({
  id,
  title: `${subject} deck`,
  language: "en",
  kind: "school",
  visibility,
  officialSources: "The teacher's notes.",
  description: `A made-up ${subject} deck.`,
})
const deck = (subject: string, licence = "own words") => ({ title: `${subject} notes`, url: "https://example.com/notes", licence })

const DECKS = [
  { id: "deck-maths", subject: "Maths", csv: 'term,meaning,source,section\nPrime,"A number with two factors, one and itself",p.2,Numbers\nSquare,A number times itself,,Numbers\nRadius,Half the width of a circle,p.9,Shapes\n' },
  { id: "deck-history", subject: "History", csv: "term;meaning\nTreaty;An agreement between states\nSiege;Surrounding a place to force it to give in\n" },
] as const

for (const { id, subject, csv } of DECKS) {
  test(`${id}: a CSV becomes a private exam in one step, and the exam checks and loads`, async (t) => {
    const { repo, store, write } = world(t)
    const made = await importExam(repo, { basics: basics(id, subject), file: write("deck.csv", csv), format: "csv", deck: deck(subject) })
    assert.equal(made.where, "private")
    assert.equal(made.dir, path.join(store, "exams", id), "the exam is in the private store")
    assert.equal(existsSync(path.join(repo, "exams", id)), false, "nothing is written inside the repository")
    const exam = loadExam(repo, id)
    assert.equal(exam.meta.visibility, "private")
    assert.equal(exam.glossary.ok && exam.glossary.glossary.terms.length, made.terms)
    assert.deepEqual((await checkExams(repo, id)).map((result) => result.problems), [[]])
    assert.deepEqual(listExams(repo).map((item) => item.id), [id])
    // Every card cites the deck's source, which sources.json lists with its licence.
    if (exam.glossary.ok) for (const term of exam.glossary.glossary.terms) assert.equal(term.sourceUrl, "https://example.com/notes", term.term)
    assert.deepEqual(JSON.parse(readFileSync(path.join(made.dir, "sources.json"), "utf8")), [{ id: "Deck", title: `${subject} notes`, url: "https://example.com/notes", licence: "own words" }])
  })
}

test("the sections of a deck come from its section column, and a card with no section is unnumbered", async (t) => {
  const { repo, write } = world(t)
  await importExam(repo, { basics: basics("deck-maths", "Maths"), file: write("deck.csv", `${DECKS[0].csv}Lone,A card with no section,,\n`), format: "csv", deck: deck("Maths") })
  const exam = loadExam(repo, "deck-maths")
  assert.deepEqual(exam.sections.map((section) => section.title), ["Numbers", "Shapes"])
  assert.deepEqual(exam.glossary.ok && exam.glossary.glossary.terms.map((term) => [term.term, term.guides, term.source]), [
    ["Prime", ["1"], "Deck, p.2"],
    ["Square", ["1"], "Deck"],
    ["Radius", ["2"], "Deck, p.9"],
    ["Lone", [], "Deck"],
  ])
})

test("a quoted cell may hold the separator, a doubled quote and a line break, and tab separated exports work", () => {
  assert.deepEqual(csvRows('term,meaning\n"A, B","say ""hi""\nthere"\n'), [["term", "meaning"], ["A, B", 'say "hi"\nthere']])
  assert.deepEqual(csvRows("﻿front\tback\r\nOne\tFirst\r\n"), [["front", "back"], ["One", "First"]])
  assert.throws(() => csvRows('term,meaning\n"open,cell'), /never closed/)
  assert.deepEqual(parseCsv("front\tback\r\nOne\tFirst\r\n").cards.map((card) => [card.term, card.meaning]), [["One", "First"]], "front and back are term and meaning")
})

test("a CSV with bad rows is refused with each problem named by its row, and nothing is written", async (t) => {
  const { repo, store, write } = world(t)
  const bad = "term,meaning\nPrime,A number\n,Orphan meaning\nSquare,\nprime,Again\n"
  await assert.rejects(importExam(repo, { basics: basics("deck-maths", "Maths"), file: write("bad.csv", bad), format: "csv", deck: deck("Maths") }), (error: Error) => {
    assert.match(error.message, /row 3: the term is empty/)
    assert.match(error.message, /row 4: "Square" has no meaning/)
    assert.match(error.message, /row 5: the term "prime" is already at row 2/)
    return true
  })
  assert.equal(existsSync(store), false)
  assert.match(parseCsv("name,text\nA,B\n").problems.join(), /row 1: the first row must name the columns/)
  await assert.rejects(importExam(repo, { basics: basics("deck-maths", "Maths"), file: write("empty.csv", "term,meaning\n"), format: "csv", deck: deck("Maths") }), /holds no terms/)
})

test("a Markdown deck with sections, terms, meanings over several lines and a source line becomes an exam", async (t) => {
  const { repo, write } = world(t)
  const markdown = "# Numbers\n\n## Prime\nA number with exactly\ntwo factors.\n\nSource: p.2\n\n## Square\nA number times itself.\n\n# Shapes\n## Radius\nHalf the width.\n"
  const parsed = parseMarkdown(markdown)
  assert.deepEqual(parsed.problems, [])
  assert.deepEqual(parsed.cards.map((card) => [card.term, card.meaning, card.source, card.section]), [
    ["Prime", "A number with exactly two factors.", "p.2", "Numbers"],
    ["Square", "A number times itself.", "", "Numbers"],
    ["Radius", "Half the width.", "", "Shapes"],
  ])
  await importExam(repo, { basics: basics("deck-history", "History"), file: write("deck.md", markdown), format: "markdown", deck: deck("History") })
  assert.equal(loadExam(repo, "deck-history").sections.length, 2)
  const bad = parseMarkdown("Stray text\n## Treaty\n## Siege\nSurrounding a place.\n#\n")
  assert.deepEqual(bad.problems, ["line 1: text outside a term (start each term with ## Term)", 'line 2: "Treaty" has no meaning', "line 5: a section heading has no title"])
})

test("an import is private unless asked, and public only with a licence that lets the text be published", async (t) => {
  const { repo, write } = world(t)
  const file = write("deck.csv", DECKS[0].csv)
  for (const licence of ["none", "Unknown", "All rights reserved", "No licence"]) {
    await assert.rejects(importExam(repo, { basics: basics("deck-maths", "Maths", "public"), file, format: "csv", deck: deck("Maths", licence) }), /does not let the text be published/, licence)
  }
  assert.equal(existsSync(path.join(repo, "exams")), false, "a refused public import writes nothing")
  await importExam(repo, { basics: basics("deck-maths", "Maths", "public"), file, format: "csv", deck: deck("Maths", "CC BY 4.0") })
  assert.equal(loadExam(repo, "deck-maths").meta.visibility, "public")
  assert.equal(existsSync(path.join(repo, "exams", "deck-maths", "exam.json")), true)
  await assert.rejects(importExam(repo, { basics: basics("deck-maths", "Maths"), file, format: "csv", deck: deck("Maths") }), /already exists/)
})

test("an import refuses a bad id, a missing file and a source the schema rejects, and removes what it wrote", async (t) => {
  const { repo, store, write } = world(t)
  const file = write("deck.csv", DECKS[0].csv)
  await assert.rejects(importExam(repo, { basics: basics("Bad Id", "Maths"), file, format: "csv", deck: deck("Maths") }), /is not an exam id/)
  await assert.rejects(importExam(repo, { basics: basics("exams", "Maths"), file, format: "csv", deck: deck("Maths") }), /is not an exam id/)
  await assert.rejects(importExam(repo, { basics: basics("deck-maths", "Maths"), file: path.join(repo, "nothing.csv"), format: "csv", deck: deck("Maths") }), /There is no file/)
  await assert.rejects(importExam(repo, { basics: basics("deck-maths", "Maths"), file, format: "csv", deck: { ...deck("Maths"), url: "http://example.com" } }), /did not pass the check, so nothing was kept[\s\S]*https/)
  assert.deepEqual(existsSync(path.join(store, "exams")) ? readdirSync(path.join(store, "exams")) : [], [])
})

test("an import never writes into or removes a folder that is already there, even one with no exam.json", async (t) => {
  const { repo, store, write } = world(t)
  const file = write("deck.csv", DECKS[0].csv)
  for (const dir of [path.join(store, "exams", "old-format"), path.join(repo, "exams", "hand-made")]) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, "pack.json"), "{}")
    const visibility = dir.startsWith(repo) ? "public" : "private"
    const id = path.basename(dir)
    await assert.rejects(importExam(repo, { basics: basics(id, "Maths", visibility), file, format: "csv", deck: deck("Maths", "CC BY 4.0") }), /already exists, so nothing was written/, id)
    assert.deepEqual(readdirSync(dir), ["pack.json"], `${id} keeps its file`)
    if (visibility === "private") {
      await assert.rejects(newExam(repo, basics(id, "Maths")), /already exists, so nothing was written/, id)
      assert.deepEqual(readdirSync(dir), ["pack.json"], `${id} keeps its file after exam:new`)
    }
  }
})

test("a message names the line of the file, also after a blank line or a line break inside a quoted cell", () => {
  const text = 'term,meaning\n\nPrime,"two\nfactors"\n,Orphan\nSquare,\n'
  assert.deepEqual(csvLines(text).map((row) => row.line), [1, 3, 5, 6])
  assert.deepEqual(parseCsv(text).problems, ["row 5: the term is empty", 'row 6: "Square" has no meaning'])
  assert.deepEqual(csvLines("a,b\r\n\r\nc,d\r\n").map((row) => row.line), [1, 3])
  assert.match(parseCsv("\n\nname,text\nA,B\n").problems.join(), /row 3: the first row must name the columns/)
  assert.throws(() => csvRows('term,meaning\nA,"open'), /starts on line 2 is never closed/)
})

test("text after a closing quote is refused rather than glued onto the cell, and spaces after it are fine", () => {
  assert.throws(() => csvRows('term,meaning\n"a"b,c\n'), /Line 2: text follows a closing quote/)
  assert.deepEqual(csvRows('term,meaning\n"a" ,c\n'), [["term", "meaning"], ["a", "c"]])
})

test("a deck far larger than any real one is refused before it is read", async (t) => {
  const { repo, store, write } = world(t)
  const big = write("big.csv", "term,meaning\n")
  writeFileSync(big, Buffer.alloc(9 * 1024 * 1024, "a"))
  await assert.rejects(importExam(repo, { basics: basics("deck-big", "Big"), file: big, format: "csv", deck: deck("Big") }), /over 8 MB/)
  assert.equal(existsSync(store), false)
  // A path that is not a plain file (a folder here; a pipe or a device reports no size) is never read.
  await assert.rejects(importExam(repo, { basics: basics("deck-dir", "Dir"), file: path.dirname(big), format: "csv", deck: deck("Dir") }), /is not a plain file/)
  assert.equal(existsSync(store), false)
})

test("exam:new makes an empty private exam that says it is unfinished and passes the check", async (t) => {
  const { repo, store } = world(t)
  const made = await newExam(repo, basics("blank-maths", "Maths"))
  assert.equal(made.dir, path.join(store, "exams", "blank-maths"))
  const exam = loadExam(repo, "blank-maths")
  assert.match(exam.meta.notice ?? "", /Unfinished/)
  assert.match(exam.meta.homeNotice ?? "", /Unfinished/, "Home shows the unfinished line of a new exam")
  assert.doesNotMatch(exam.meta.homeNotice ?? "", /pnpm|\.yaml/, "a learner is shown plain words, not a command")
  assert.match(exam.meta.notice ?? "", /pnpm exam:import/, "exam:check says how to fix it")
  assert.match(noticeFor("study", exam) ?? "", /Unfinished/)
  assert.deepEqual((await checkExams(repo, "blank-maths"))[0]?.problems, [])
  await assert.rejects(newExam(repo, basics("blank-maths", "Maths")), /already exists/)
  await assert.rejects(newExam(repo, basics("blank-history", "History", "public")), /starts private/)
})

test("a terms-only imported exam has the features its content supports and names what the others wait for", async (t) => {
  const { repo, write } = world(t)
  process.env.QUIZ_ROOT = repo
  process.env.QUIZ_EXAM = "deck-maths"
  process.env.QUIZ_EXAM_SETTING_FILE = path.join(repo, "none.json")
  await importExam(repo, { basics: basics("deck-maths", "Maths"), file: write("deck.csv", DECKS[0].csv), format: "csv", deck: deck("Maths") })
  const play = loadPlay()
  assert.ok(play.ok)
  assert.equal(play.glossary.terms.length, 3)
  assert.equal(play.items.length, 0, "no scenes yet, so the Voice quiz has nothing to ask")
  const exam = loadExam(repo, "deck-maths")
  assert.equal(isMissing("glossary", exam), false, "Flashcards and Glossary have their terms")
  assert.equal(noticeFor("glossary", exam), null)
  for (const need of ["scenes", "questions", "study"] as const) assert.ok(noticeFor(need, exam), `${need} says what it waits for`)
})

test("exam:check names every problem of an exam in one run", async (t) => {
  const { repo, scratch } = world(t)
  const dir = path.join(repo, "exams", "broken-maths")
  const files = plainFiles("broken-maths", "Maths")
  files["glossary.yaml"] = [
    "entries:",
    "  - term: Alpha",
    "    meaning: The first.",
    "    source: N",
    "  - term: alpha",
    "    meaning: Again.",
    "    source: N",
    "  - term: Beta",
    "    meaning: The second.",
    "  - term: Gamma",
    "    meaning: The third.",
    "    source: Nobody",
    "",
  ].join("\n")
  files["scenes.json"] = [
    { id: "s1", correct: "Delta", distractors: ["Alpha", "Beta"], scene: "A situation.", constraint: "A limit." },
    { id: "s1", correct: "Alpha", distractors: ["Beta", "Gamma"], scene: "The Alpha is first.", constraint: "A limit." },
  ]
  files["terms.txt"] = "Alpha\nOmega\n"
  files["study.json"] = {
    sections: [{ id: "lost", title: "Lost", weight: 100, description: "Nowhere.", topics: [] }],
    questions: [
      { id: "dup", sectionId: "one", topicId: "t", question: "Q?", options: ["a", "b"], correctIndex: 0, explanation: "e", whyOthersWrong: ["w"], difficulty: "easy" },
      { id: "dup", sectionId: "one", topicId: "t", question: "Q?", options: ["a", "b"], correctIndex: 0, explanation: "e", whyOthersWrong: ["w"], difficulty: "easy" },
    ],
  }
  writeFileSet(files, dir)
  const result = await checkExamFolder({ id: "broken-maths", dir, where: "public" })
  const text = result.problems.join("\n")
  assert.match(text, /glossary\.yaml: "Beta" has no source/)
  // The loader stops at the first fault, so the rest is reported after the row problems are fixed.
  writeFileSync(path.join(dir, "glossary.yaml"), String(files["glossary.yaml"]).replace("    meaning: The second.\n", "    meaning: The second.\n    source: N\n"))
  const second = (await checkExamFolder({ id: "broken-maths", dir, where: "public" })).problems.join("\n")
  assert.match(second, /the term "alpha" appears twice \(also as "Alpha"\)/)
  assert.match(second, /"Gamma" cites source "Nobody", which sources\.json does not list/)
  assert.match(second, /the scene id "s1" appears twice/)
  assert.match(second, /scene "s1" has the answer "Delta", which is not a glossary term/)
  assert.match(second, /scene "s1" names its own answer/)
  assert.match(second, /terms\.txt: "Omega" has no glossary entry/)
  assert.match(second, /study\.json: section "lost" is not listed/)
  assert.match(second, /the question id "dup" appears twice/)
  assert.match(second, /source N has no licence/)
  assert.ok(scratch)
})

test("exam:check says what is wrong with a missing file, bad JSON and the wrong visibility", async (t) => {
  const { repo, store } = world(t)
  const files = plainFiles("lost-maths", "Maths")
  const dir = path.join(repo, "exams", "lost-maths")
  writeFileSet(files, dir)
  rmSync(path.join(dir, "scenes.json"))
  assert.deepEqual((await checkExamFolder({ id: "lost-maths", dir, where: "public" })).problems, ["Exam lost-maths has no scenes.json"])
  writeFileSync(path.join(dir, "scenes.json"), "[")
  assert.match((await checkExamFolder({ id: "lost-maths", dir, where: "public" })).problems.join(), /scenes\.json is not valid JSON/)
  writeFileSync(path.join(dir, "scenes.json"), "[]")
  writeFileSet({ ...plainFiles("hidden-maths", "Maths"), "exam.json": { ...(plainFiles("hidden-maths", "Maths")["exam.json"] as object), visibility: "public" } }, path.join(store, "exams", "hidden-maths"))
  const hidden = (await checkExams(repo, "hidden-maths"))[0]
  assert.match(hidden?.problems.join() ?? "", /says visibility "public" but the folder is in the private exams folder: move it with pnpm exam:move hidden-maths --public/)
  const v1 = path.join(repo, "exams", "old-maths")
  mkdirSync(v1, { recursive: true })
  writeFileSync(path.join(v1, "exam.json"), JSON.stringify({ id: "old-maths" }))
  assert.match((await checkExams(repo, "old-maths"))[0]?.problems.join() ?? "", /format 1.*pnpm exam:migrate old-maths/)
  await assert.rejects(checkExams(repo, "nothing-here"), /There is no exam "nothing-here"/)
})

test("exam:check names a term of terms.txt that no voice scene asks, and an exam with no scenes yet is not held to it", async (t) => {
  const { repo } = world(t)
  const files = plainFiles("scene-maths", "Maths")
  files["glossary.yaml"] = "entries:\n  - term: Alpha\n    meaning: The first.\n    source: N\n  - term: Beta\n    meaning: The second.\n    source: N\n  - term: Gamma\n    meaning: The third.\n    source: N\n"
  files["terms.txt"] = "Alpha\nBeta\nGamma\n"
  const dir = path.join(repo, "exams", "scene-maths")
  writeFileSet(files, dir)
  const noScenes = (await checkExamFolder({ id: "scene-maths", dir, where: "public" })).problems
  assert.equal(noScenes.some((problem) => /voice scene/.test(problem)), false, "no scenes yet: nothing to cover")
  files["scenes.json"] = [{ id: "first", correct: "Alpha", distractors: ["Beta", "Gamma"], scene: "A pupil needs the first thing.", constraint: "Nothing else will do." }]
  writeFileSet(files, dir)
  const problems = (await checkExamFolder({ id: "scene-maths", dir, where: "public" })).problems.filter((problem) => /voice scene/.test(problem))
  assert.deepEqual(problems, [
    'terms.txt: "Beta" is not the answer to any voice scene (add a scene for it, or list it in notAsked in exam.json)',
    'terms.txt: "Gamma" is not the answer to any voice scene (add a scene for it, or list it in notAsked in exam.json)',
  ])
  files["exam.json"] = { ...(files["exam.json"] as object), notAsked: ["beta", "GAMMA"] }
  writeFileSet(files, dir)
  assert.equal((await checkExamFolder({ id: "scene-maths", dir, where: "public" })).problems.some((problem) => /voice scene/.test(problem)), false, "notAsked names the terms no scene asks, without regard to case")
})

test("exam:check treats a section called constructor or toString as unlisted, not as the object's own inherited property", async (t) => {
  const { repo } = world(t)
  const files = plainFiles("proto-maths", "Maths")
  files["study.json"] = {
    sections: [{ id: "constructor", title: "Odd", weight: 100, description: "Named like an inherited property.", topics: [] }],
    questions: [{ id: "q1", sectionId: "toString", topicId: "t", question: "Q?", options: ["a", "b"], correctIndex: 0, explanation: "e", whyOthersWrong: ["w"], difficulty: "easy" }],
  }
  const dir = path.join(repo, "exams", "proto-maths")
  writeFileSet(files, dir)
  const text = (await checkExamFolder({ id: "proto-maths", dir, where: "public" })).problems.join("\n")
  assert.match(text, /study\.json: section "constructor" is not listed in any section's studySections/)
  assert.match(text, /question "q1" is in section "toString", which is not listed in sections\.json/)
})

test("a study section called __proto__ that sections.json lists is listed, not dropped by the assignment", async (t) => {
  const { repo } = world(t)
  const files = plainFiles("dunder-maths", "Maths")
  files["sections.json"] = [{ id: "1", title: "One", studySections: ["__proto__"] }, { id: "2", title: "Two", studySections: [] }]
  files["study.json"] = {
    sections: [{ id: "__proto__", title: "Odd", weight: 100, description: "Named like the prototype.", topics: [] }],
    questions: [{ id: "q1", sectionId: "__proto__", topicId: "t", question: "Q?", options: ["a", "b"], correctIndex: 0, explanation: "e", whyOthersWrong: ["w"], difficulty: "easy" }],
  }
  const dir = path.join(repo, "exams", "dunder-maths")
  writeFileSet(files, dir)
  const text = (await checkExamFolder({ id: "dunder-maths", dir, where: "public" })).problems.join("\n")
  assert.doesNotMatch(text, /not listed/, "the listed section is not reported as unlisted")
  assert.equal(Object.hasOwn(loadExam(repo, "dunder-maths").meta.sectionOf, "__proto__"), true)
})

test("exam:check with no name checks every exam, and an id in both roots is a problem", async (t) => {
  const { repo, store } = world(t)
  writeFileSet(plainFiles("one-maths", "Maths"), path.join(repo, "exams", "one-maths"))
  const privateFiles = plainFiles("two-history", "History")
  privateFiles["exam.json"] = { ...(privateFiles["exam.json"] as object), visibility: "private" }
  writeFileSet(privateFiles, path.join(store, "exams", "two-history"))
  const results = await checkExams(repo)
  assert.deepEqual(results.map((result) => [result.id, result.where]), [["one-maths", "public"], ["two-history", "private"]])
  // A public exam is held to the source rule; a private one is not.
  assert.match(results[0]?.problems.join() ?? "", /source N has no licence/)
  assert.deepEqual(results[1]?.problems, [])
  writeFileSet(privateFiles, path.join(store, "exams", "one-maths"))
  assert.ok((await checkExams(repo)).some((result) => result.problems.some((problem) => /is in both exams\/ and the private store/.test(problem))))
  const both = (await checkExams(repo)).flatMap((result) => result.problems).filter((problem) => /is in both/.test(problem))
  assert.ok(both.length > 0)
  assert.ok(both.every((problem) => !/exam:move/.test(problem)), "the message does not send the author to a command that cannot help")
  assert.throws(() => loadExam(repo, "one-maths"), /keep the one you want and move the other out of the way by hand, either its exams\/<id> folder or its folder in the private store \(pnpm exam:move cannot choose between two copies\)/)
})

test("every exam the repository ships passes exam:check, public source rule included", async (t) => {
  world(t)
  const results = await checkExams(testRoot)
  assert.ok(results.length >= 3)
  assert.deepEqual(results.filter((result) => result.problems.length > 0).map((result) => [result.id, result.problems]), [])
})

test("the source rule says what is wrong with a source, by id", () => {
  assert.deepEqual(sourceRuleProblems([]), ["sources.json lists no source"])
  assert.deepEqual(sourceRuleProblems([{ id: "A", title: "T", url: "https://example.com" }]), ['source A has no licence (write the licence, or "own words" when the text is yours)'])
  assert.deepEqual(sourceRuleProblems([{ id: "A", title: "T", url: "https://example.com", licence: "own words" }]), [])
})

test("the scripts read their options, refuse unknown and unfinished ones, and make an exam from a CSV in one command", (t) => {
  assert.deepEqual(parseFlags(["a.csv", "--id", "x", "--public"], { values: ["id"], switches: ["public"] }), { words: ["a.csv"], values: { id: "x" }, switches: new Set(["public"]) })
  assert.throws(() => parseFlags(["--idd", "x"], { values: ["id"], switches: [] }), /Unknown option --idd/)
  assert.throws(() => parseFlags(["--id"], { values: ["id"], switches: [] }), /--id needs a value/)
  assert.throws(() => parseFlags(["--id", "a", "--id", "b"], { values: ["id"], switches: [] }), /--id is given twice/)

  const { repo, store, write } = world(t)
  const quiz = path.join(import.meta.dirname, "..")
  const run = (script: string, args: string[]) =>
    spawnSync("node", [path.join(quiz, "scripts", script), ...args], { cwd: quiz, encoding: "utf8", env: { ...process.env, QUIZ_ROOT: repo, QUIZ_PRIVATE_DIR: store } })
  const file = write("deck.csv", DECKS[1].csv)
  const missing = run("exam-import.mts", [file, "--id", "deck-history", "--title", "History deck"])
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /Missing --source-title, --source-url, --licence/)
  const done = run("exam-import.mts", [file, "--id", "deck-history", "--title", "History deck", "--source-title", "History notes", "--source-url", "https://example.com/notes", "--licence", "own words"])
  assert.equal(done.status, 0, done.stderr)
  assert.match(done.stdout, /deck-history: imported 2 terms, private/)
  const checked = run("exam-check.mts", ["deck-history"])
  assert.equal(checked.status, 0, checked.stderr)
  assert.match(checked.stdout, /deck-history \(private\): ok, 2 terms, 0 scenes, 0 written questions/)
  const made = run("exam-new.mts", ["blank-maths", "--title", "Maths", "--kind", "school"])
  assert.equal(made.status, 0, made.stderr)
  assert.equal(run("exam-new.mts", ["blank-maths", "--title", "Maths", "--kind", "nonsense"]).status, 1)
  // Unfinished exams are checked too, and the whole server is checked when no name is given.
  const all = run("exam-check.mts", [])
  assert.equal(all.status, 0, all.stdout + all.stderr)
  assert.match(all.stdout, /blank-maths \(private\): ok/)
  writeFileSync(path.join(store, "exams", "deck-history", "terms.txt"), "Nothing\n")
  const failing = run("exam-check.mts", ["deck-history"])
  assert.equal(failing.status, 1)
  assert.match(failing.stdout, /terms\.txt: "Nothing" has no glossary entry/)
})

test("the loader's message is split by its exact prefix, so an exam name is never read as a pattern", () => {
  // The name of the exam comes from the command line. A dot in it must match a dot only, never any character.
  assert.deepEqual(loaderProblems(new Error("Exam a.b: scenes.json: one; terms.txt: two"), "a.b", []), ["scenes.json: one", "terms.txt: two"])
  assert.deepEqual(loaderProblems(new Error("Exam axb: scenes.json: one"), "a.b", []), ["Exam axb: scenes.json: one"], "another exam's message is kept whole")
  assert.deepEqual(loaderProblems(new Error("Exam (x: one"), "(x", []), ["one"], "a bracket in the name is not an unbalanced group")
  assert.deepEqual(loaderProblems(new Error("something else broke"), "a.b", []), ["something else broke"])
})
