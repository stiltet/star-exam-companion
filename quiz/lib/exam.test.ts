import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test, { after } from "node:test"
import { examId, listExams, loadExam, examDir, selectedExamProblem, setActiveExam } from "./exam.ts"
import { sourceUrlFrom } from "./exam-v2.ts"
import { itemsFromGlossary } from "./round.ts"
import { testRoot } from "./test-exam.ts"
import { checkReading, readingProblem } from "../vendors/registry.ts"

// The exam validator: every folder under exams/ must meet the same rules, so an exam added by
// anyone is checked the moment it lands. docs/exams.md lists them.
// Scratch folders the tests make, removed when the file's tests end.
const scratch: string[] = []
after(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true })
})
const tempDir = (name: string) => {
  const dir = mkdtempSync(path.join(tmpdir(), name))
  scratch.push(dir)
  return dir
}

const ids = readdirSync(path.join(testRoot, "exams"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

test("there is at least one exam", () => {
  assert.ok(ids.length > 0)
})

for (const id of ids) {
  test(`exam ${id} meets the exam rules`, () => {
    const exam = loadExam(testRoot, id)
    assert.equal(exam.meta.id, id)

    const parsed = exam.glossary
    assert.equal(parsed.ok, true, `${id}/glossary.yaml does not parse`)
    if (!parsed.ok) return
    const glossary = parsed.glossary
    // An exam that says it is unfinished (a `notice`) may have no glossary entries yet; a finished one may not.
    if (!exam.meta.notice) assert.ok(glossary.terms.length > 0, "the glossary has no entries")
    for (const term of glossary.terms) assert.ok(term.source.trim() !== "", `${id}/glossary.yaml: "${term.term}" names no source`)

    const sections = exam.sections
    assert.ok(sections.length > 0, `${id}/sections.json: no sections`)
    assert.equal(sections.reduce((total, section) => total + section.weight, 0), 100, `${id}/sections.json: weights must add up to 100`)
    assert.equal(new Set(sections.map((section) => section.id)).size, sections.length, `${id}/sections.json: a section number repeats`)

    // Scenes: unique ids, two to five distractors, each term in the glossary, no scene names its answer.
    const ids = exam.scenes.map((scene) => scene.id)
    assert.equal(new Set(ids).size, ids.length, `${id}/scenes.json: a scene id repeats`)
    for (const scene of exam.scenes) {
      assert.ok(scene.distractors.length >= 2 && scene.distractors.length <= 5, `${scene.id}: needs two to five distractors`)
      assert.ok(scene.scene.trim() && scene.constraint.trim(), `${scene.id}: needs a scene and a constraint`)
      const name = new RegExp(`\\b${scene.correct.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i")
      assert.equal(name.test(scene.scene) || name.test(scene.constraint), false, `${scene.id}: the scene names its own answer`)
    }
    const items = itemsFromGlossary(glossary, exam.scenes)
    assert.equal(items.length, exam.scenes.length, `${id}/scenes.json: a scene names a term the glossary does not have`)
    for (const item of items) assert.ok(sections.some((section) => section.id === item.section), `${item.id}: its guide section is not in sections.json`)

    // Every term the exam guide names, and every glossary entry, is the answer to a scene.
    const answers = new Set(exam.scenes.map((scene) => scene.correct.toLowerCase()))
    const skipped = exam.meta.notAsked ?? []
    const asked = (name: string) => {
      if (answers.has(name.toLowerCase())) return true
      const pair = glossary.renames.find((item) => [item.oldName, item.newName].some((other) => other.toLowerCase() === name.toLowerCase()))
      return pair !== undefined && (answers.has(pair.oldName.toLowerCase()) || answers.has(pair.newName.toLowerCase()))
    }
    const glossaryNames = new Set(glossary.terms.map((term) => term.term.toLowerCase()))
    assert.deepEqual(glossary.terms.map((term) => term.term).filter((name) => !skipped.includes(name) && !asked(name)), [], "a glossary entry no scene asks")
    assert.deepEqual(exam.terms.filter((name) => !glossaryNames.has(name.toLowerCase())), [], "a term in terms.txt has no glossary entry")
    assert.deepEqual(exam.terms.filter((name) => !asked(name)), [], "a term in terms.txt no scene asks")

    // Read Aloud: an exam with a course reading has its courses; scenes may name only those.
    if (exam.meta.reading) {
      assert.ok(exam.courses.length > 0, `${id}/reading.json: reading is on but no courses are listed`)
      for (const scene of exam.scenes) if (scene.course) assert.ok(exam.courses.some((course) => course.id === scene.course), `${scene.id}: course ${scene.course} is not in reading.json`)
    } else {
      assert.equal(exam.courses.length, 0)
    }

    // Study data: sections map to exam sections, questions are well formed.
    for (const section of exam.study.sections) assert.ok(Object.hasOwn(exam.meta.sectionOf, section.id), `study.json: section "${section.id}" is not in exam.json sectionOf`)
    for (const target of Object.values(exam.meta.sectionOf)) assert.ok(sections.some((section) => String(section.id) === target), `exam.json sectionOf: "${target}" is not a section in sections.json`)
    for (const question of exam.study.questions) {
      assert.ok(Object.hasOwn(exam.meta.sectionOf, question.sectionId), `${question.id}: section "${question.sectionId}" is not in exam.json sectionOf`)
      assert.ok(Number.isInteger(question.correctIndex) && question.correctIndex >= 0 && question.correctIndex < question.options.length, `${question.id}: correctIndex is outside the options`)
    }
    for (const section of exam.study.sections) for (const topic of section.topics) for (const entry of topic.studyQA ?? []) assert.ok(entry.officialSource, `${topic.id}: a study answer names no official source`)
  })
}

test("an exam name that is not a plain slug is refused, so QUIZ_EXAM cannot reach another folder", () => {
  for (const bad of ["../quiz", "a/b", "Upper", "", "a..b", "-x"]) assert.throws(() => examDir(testRoot, bad), /not an exam name/, bad)
})

test("a missing exam says which file it lacks", () => {
  assert.throws(() => loadExam(testRoot, "no-such-exam"), /no exam\.json/)
})

test("the chosen exam comes from the setting file, then QUIZ_EXAM, then the default", () => {
  const before = { file: process.env.QUIZ_EXAM_SETTING_FILE, exam: process.env.QUIZ_EXAM }
  const file = path.join(tempDir("setting-"), "active-exam.json")
  process.env.QUIZ_EXAM_SETTING_FILE = file
  try {
    delete process.env.QUIZ_EXAM
    assert.equal(examId(testRoot), "generative-ai-leader", "no choice yet")
    process.env.QUIZ_EXAM = "agentic-architect"
    assert.equal(examId(testRoot), "agentic-architect", "the environment is the default choice")
    assert.equal(setActiveExam("generative-ai-leader", testRoot), true)
    assert.equal(JSON.parse(readFileSync(file, "utf8")).exam, "generative-ai-leader")
    assert.equal(examId(testRoot), "generative-ai-leader", "the choice wins over the environment")
    writeFileSync(file, '{"exam":"no-such-exam"}')
    assert.throws(() => examId(testRoot), /selected exam "no-such-exam" is not in exams\//, "a choice naming a missing exam is refused by name, not replaced by another exam")
    writeFileSync(file, "not json")
    assert.throws(() => examId(testRoot), /saved choice of exam cannot be read/, "an unreadable choice is refused, not ignored")
    writeFileSync(file, '{"exam":3}')
    assert.throws(() => examId(testRoot), /names no exam/, "a choice with no exam name is refused")
    rmSync(file)
    assert.equal(examId(testRoot), "agentic-architect", "with no choice at all the environment is used")
  } finally {
    for (const [key, value] of [["QUIZ_EXAM_SETTING_FILE", before.file], ["QUIZ_EXAM", before.exam]] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})

test("only an exam in exams/ can be chosen, and every exam is listed with its title", () => {
  const before = process.env.QUIZ_EXAM_SETTING_FILE
  process.env.QUIZ_EXAM_SETTING_FILE = path.join(tempDir("setting-"), "active-exam.json")
  try {
    for (const bad of ["../quiz", "no-such-exam", "", "Upper"]) assert.equal(setActiveExam(bad, testRoot), false, bad)
    const exams = listExams(testRoot)
    assert.deepEqual(exams.map((exam) => exam.id).sort(), ids.slice().sort())
    assert.equal(exams.find((exam) => exam.id === "agentic-architect")?.title, "Professional Agentic Architect")
  } finally {
    if (before === undefined) delete process.env.QUIZ_EXAM_SETTING_FILE
    else process.env.QUIZ_EXAM_SETTING_FILE = before
  }
})

test("courses without reading text are listed with a reason, and a malformed entry is refused", () => {
  const aa = loadExam(testRoot, "agentic-architect")
  assert.match(aa.meta.notice ?? "", /^Unfinished:/, "the Pages demo keeps its static Unfinished notice")
  assert.equal(aa.noReading.length, 0)
  assert.equal(aa.courses.length, 8)
  assert.ok(aa.noReading.every((course) => /^\d+$/.test(course.id) && /^\d+$/.test(course.template) && course.title && course.why))
  assert.deepEqual(aa.noReading.map((course) => course.template), [])
  assert.deepEqual(aa.courses.filter((course) => course.provider === "private").map((course) => course.template), ["1504", "1672", "1564", "1832", "1596", "1436", "1782", "1385"])
  assert.equal(new Set([...aa.courses, ...aa.noReading].map((course) => course.id)).size, 8, "every course of the path has its own id")
  assert.equal(loadExam(testRoot, "generative-ai-leader").noReading.length, 0)
  const root = examWith(() => {})
  const file = path.join(root, "exams/agentic-architect/reading.json")
  const data = JSON.parse(readFileSync(file, "utf8"))
  data.noReading = [{ id: "9", template: "x", title: "Broken", why: "no number" }]
  writeFileSync(file, JSON.stringify(data))
  assert.throws(() => loadExam(root, "agentic-architect"), /noReading course/)
})

test("an exam whose files do not load is refused, so a switch never reports success and then keeps the old exam", () => {
  const before = process.env.QUIZ_EXAM_SETTING_FILE
  process.env.QUIZ_EXAM_SETTING_FILE = path.join(tempDir("setting-"), "active-exam.json")
  try {
    const root = examWith(() => {})
    writeFileSync(path.join(root, "exams/agentic-architect/scenes.json"), "not json")
    assert.equal(listExams(root).some((exam) => exam.id === "agentic-architect"), true, "exam.json alone still reads")
    assert.equal(setActiveExam("agentic-architect", root), false)
    // A glossary that reads but does not parse fails every page, so it is refused too.
    const parseRoot = examWith(() => {})
    const glossaryFile = path.join(parseRoot, "exams/agentic-architect/glossary.yaml")
    writeFileSync(glossaryFile, `${readFileSync(glossaryFile, "utf8")}\n  - term: Broken\n    meaning: ""\n    source: SG\n`)
    assert.throws(() => loadExam(parseRoot, "agentic-architect"), /glossary\.yaml entries\.\d+\.meaning/, "the appended entry cannot be read")
    assert.equal(setActiveExam("agentic-architect", parseRoot), false)
  } finally {
    if (before === undefined) delete process.env.QUIZ_EXAM_SETTING_FILE
    else process.env.QUIZ_EXAM_SETTING_FILE = before
  }
})

// A copy of the Agentic Architect exam in a scratch repo root, changed by `change`.
function examWith(change: (files: { meta: Record<string, unknown>; courses: Record<string, unknown> }) => void): string {
  const root = tempDir("exam-")
  mkdirSync(path.join(root, "exams"))
  cpSync(path.join(testRoot, "exams/agentic-architect"), path.join(root, "exams/agentic-architect"), { recursive: true })
  const metaFile = path.join(root, "exams/agentic-architect/exam.json")
  const coursesFile = path.join(root, "exams/agentic-architect/reading.json")
  const files = { meta: JSON.parse(readFileSync(metaFile, "utf8")), courses: JSON.parse(readFileSync(coursesFile, "utf8")) }
  change(files)
  writeFileSync(metaFile, JSON.stringify(files.meta))
  writeFileSync(coursesFile, JSON.stringify(files.courses))
  return root
}

test("an exam's links must be https, and its courses well formed", () => {
  const bad: [string, (files: { meta: Record<string, unknown>; courses: Record<string, unknown> }) => void, RegExp][] = [
    ["a javascript: exam page", (f) => { (f.meta.certification as Record<string, unknown>).examPage = "javascript:alert(1)" }, /exam\.json certification\.examPage/],
    ["an http learning path", (f) => { (f.meta.certification as Record<string, unknown>).learningPath = "http://courses.example/paths/1" }, /exam\.json certification\.learningPath/],
    ["an http footer link", (f) => { f.meta.links = [{ label: "X", href: "http://example.com" }] }, /exam\.json links\.0\.href/],
    ["a course folder that climbs out", (f) => { Object.assign((f.courses.courses as object[])[0]!, { provider: "google", folder: "../../x" }) }, /may not contain/],
    ["a course format that is not rise", (f) => { Object.assign((f.courses.courses as object[])[0]!, { provider: "google", folder: "T-X/1", format: "scorm" }) }, /can only be "rise"/],
    ["an unknown reading provider", (f) => { (f.courses.courses as { provider?: string }[])[0]!.provider = "remote" }, /provider.*can only be/],
    ["a private course with a public folder", (f) => { Object.assign((f.courses.courses as object[])[0]!, { provider: "private", folder: "T-X/1" }) }, /private course in reading\.json cannot have a public bundle folder/],
  ]
  for (const [name, change, message] of bad) assert.throws(() => loadExam(examWith(change), "agentic-architect"), message, name)
  assert.doesNotThrow(() => loadExam(examWith(() => undefined), "agentic-architect"), "the unchanged copy loads")
})

test("a reading file's hosts are checked by the vendor it names, with the same cases the loader used to refuse", () => {
  const readingOf = (change: (files: { meta: Record<string, unknown>; courses: Record<string, unknown> }) => void): unknown => {
    const root = examWith(change)
    return JSON.parse(readFileSync(path.join(root, "exams/agentic-architect/reading.json"), "utf8"))
  }
  const bad: [string, (files: { meta: Record<string, unknown>; courses: Record<string, unknown> }) => void, RegExp][] = [
    ["a bundle base on a LAN host", (f) => { f.courses.bundleBase = "https://10.0.0.1/x" }, /bundleBase must be on/],
    ["a bundle base on another host", (f) => { f.courses.bundleBase = "https://evil.example/cls-html5-courses" }, /bundleBase must be on/],
    ["a path on another host", (f) => { f.courses.path = "https://evil.example/paths/1" }, /path on/],
  ]
  for (const [name, change, message] of bad) assert.throws(() => checkReading(readingOf(change), "agentic-architect"), message, name)
  assert.doesNotThrow(() => checkReading(readingOf(() => undefined), "agentic-architect"), "the unchanged copy passes")
  assert.throws(() => checkReading({ source: "nobody", path: "https://example.com/", bundleBase: "https://example.com/", courses: [{}] }, "sample"), /no vendor reads/)
  // A source is data, so a name every object inherits must not find a check: "constructor" used to pass the check and skip the hosts.
  for (const name of ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"]) {
    assert.throws(() => checkReading({ source: name, path: "javascript:alert(1)", bundleBase: "https://evil.example/x", courses: [{}] }, "sample"), /no vendor reads/, name)
  }
})

test("an exam whose reading file the vendor refuses, or names no vendor, is reported with the vendor's own words", () => {
  const problemOf = (change: (files: { meta: Record<string, unknown>; courses: Record<string, unknown> }) => void): string | null =>
    readingProblem(examWith(change), "agentic-architect")
  assert.equal(problemOf(() => undefined), null, "the unchanged copy has no problem")
  assert.match(problemOf((f) => { f.courses.bundleBase = "https://evil.example/cls-html5-courses" }) ?? "", /bundleBase must be on/)
  assert.match(problemOf((f) => { f.courses.source = "nobody" }) ?? "", /names the source "nobody", which no vendor reads/)
  const noReading = examWith(() => undefined)
  rmSync(path.join(noReading, "exams/agentic-architect/reading.json"))
  assert.equal(readingProblem(noReading, "agentic-architect"), null, "an exam that reads nothing has no reading to refuse")
})

test("exam:check names the vendor's problem with an exam's reading file and exits 1, and passes the unchanged exam", () => {
  const quiz = path.join(import.meta.dirname, "..")
  const check = (change: (files: { meta: Record<string, unknown>; courses: Record<string, unknown> }) => void) =>
    spawnSync("node", [path.join(quiz, "scripts", "exam-check.mts"), "agentic-architect"], { cwd: quiz, encoding: "utf8", env: { ...process.env, QUIZ_ROOT: examWith(change), QUIZ_PRIVATE_DIR: tempDir("private-") } })
  const fine = check(() => undefined)
  assert.equal(fine.status, 0, fine.stdout + fine.stderr)
  const offHost = check((f) => { f.courses.bundleBase = "https://evil.example/cls-html5-courses" })
  assert.equal(offHost.status, 1)
  assert.match(offHost.stdout, /agentic-architect \(public\): 1 problem[\s\S]*bundleBase must be on/)
  const noVendor = check((f) => { f.courses.source = "nobody" })
  assert.equal(noVendor.status, 1)
  assert.match(noVendor.stdout, /names the source "nobody", which no vendor reads/)
})

test("a private reading store or record inside an exam is refused", () => {
  const root = examWith(() => undefined)
  const directory = path.join(root, "exams/agentic-architect/private-reading/1786")
  mkdirSync(directory, { recursive: true })
  writeFileSync(path.join(directory, "synthetic.json"), JSON.stringify({
    pageId: "1",
    title: "Synthetic fixture",
    text: "Synthetic fixture text only.",
    savedAt: "2026-01-01T00:00:00.000Z",
  }))
  assert.throws(() => loadExam(root, "agentic-architect"), /must not contain private reading files/)
})

test("a private record under an unrelated filename is refused even after an exam was cached", () => {
  const root = examWith(() => undefined)
  loadExam(root, "agentic-architect")
  writeFileSync(path.join(root, "exams/agentic-architect/unrelated.json"), JSON.stringify({
    nested: [{ pageId: "1", title: "Synthetic fixture", text: "Synthetic fixture text only.", savedAt: "2026-01-01T00:00:00.000Z" }],
  }))
  assert.throws(() => loadExam(root, "agentic-architect"), /must not contain private reading files/)
})

test("a private record added in a subfolder of a cached exam is refused on the next load", () => {
  const root = examWith(() => undefined)
  loadExam(root, "agentic-architect")
  const nested = path.join(root, "exams/agentic-architect/notes/deeper")
  mkdirSync(nested, { recursive: true })
  writeFileSync(path.join(nested, "whatever.json"), JSON.stringify({ pageId: "1", title: "Synthetic fixture", text: "Synthetic fixture text only.", savedAt: "2026-01-01T00:00:00.000Z" }))
  assert.throws(() => loadExam(root, "agentic-architect"), /must not contain private reading files/)
})

test("a dangling link in an exam gets the linked-files message, not a raw file error", () => {
  const root = examWith(() => undefined)
  symlinkSync(path.join(root, "nowhere"), path.join(root, "exams/agentic-architect/dangling.json"))
  assert.throws(() => loadExam(root, "agentic-architect"), /must not contain linked files/)
})

test("a chosen exam that no longer reads is refused by name with what is wrong, never replaced by the default", () => {
  const before = { file: process.env.QUIZ_EXAM_SETTING_FILE, exam: process.env.QUIZ_EXAM }
  const root = tempDir("broken-")
  mkdirSync(path.join(root, "exams/broken"), { recursive: true })
  writeFileSync(path.join(root, "exams/broken/exam.json"), "not json")
  const file = path.join(root, "active-exam.json")
  writeFileSync(file, '{"exam":"broken"}')
  process.env.QUIZ_EXAM_SETTING_FILE = file
  delete process.env.QUIZ_EXAM
  try {
    assert.throws(() => examId(root), /selected exam "broken" does not load: .*(JSON|Unexpected)/)
    assert.equal(selectedExamProblem(root)?.startsWith('The selected exam "broken"'), true)
  } finally {
    for (const [key, value] of [["QUIZ_EXAM_SETTING_FILE", before.file], ["QUIZ_EXAM", before.exam]] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})

test("a chosen exam whose reading.json no longer loads is refused by name too, not only one whose exam.json is broken", () => {
  const before = { file: process.env.QUIZ_EXAM_SETTING_FILE, exam: process.env.QUIZ_EXAM }
  const root = examWith((files) => { files.courses.courses = [] })
  const file = path.join(root, "active-exam.json")
  writeFileSync(file, '{"exam":"agentic-architect"}')
  process.env.QUIZ_EXAM_SETTING_FILE = file
  delete process.env.QUIZ_EXAM
  try {
    assert.throws(() => examId(root), /selected exam "agentic-architect" does not load: .*reading\.json courses/)
  } finally {
    for (const [key, value] of [["QUIZ_EXAM_SETTING_FILE", before.file], ["QUIZ_EXAM", before.exam]] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})

test("a source's inline link must be https, like the addresses in sources.json", () => {
  const sources = [{ id: "EG", title: "Guide", url: "https://example.com/guide", licence: "own words" }]
  assert.equal(sourceUrlFrom("Guide (https://example.com/page)", sources), "https://example.com/page")
  assert.equal(sourceUrlFrom("Guide (http://example.com/page)", sources), "")
  assert.equal(sourceUrlFrom("EG p.4", sources), "https://example.com/guide")
})

test("an exam's vendor reaches the loaded exam when its exam.json names one, and is absent when it names none", () => {
  for (const id of ids) {
    const named = JSON.parse(readFileSync(path.join(examDir(testRoot, id), "exam.json"), "utf8")).vendor
    assert.equal(loadExam(testRoot, id).meta.vendor, named, `${id}: meta.vendor is not the vendor its exam.json names`)
  }
  const renamed = examWith((files) => { files.meta.vendor = "sample-vendor" })
  assert.equal(loadExam(renamed, "agentic-architect").meta.vendor, "sample-vendor")
  const unnamed = examWith((files) => { delete files.meta.vendor })
  assert.equal(loadExam(unnamed, "agentic-architect").meta.vendor, undefined)
})
