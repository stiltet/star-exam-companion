import { randomUUID } from "node:crypto"
import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { Question, StudySection } from "./exam-data.ts"
import { examJsonSchema } from "./exam-schema.ts"
import { V2_FILES, readExamV2 } from "./exam-v2.ts"
import { parseSections } from "./learn.ts"
import type { Course } from "./reading-view.ts"
import { coursesFrom, noReadingFrom, type NoReading } from "./exam-courses.ts"
import { DEFAULT_EXAM } from "./scope.ts"
import { parseGlossary, type ParseResult } from "./sources.ts"

// An exam is the folder exams/<id>/ at the repo root: everything that makes this the quiz
// for one exam. The app code holds no exam content. docs/exams.md describes the format.

export { DEFAULT_EXAM } from "./scope.ts"

const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

// One voice scene: a decision with one right term and three wrong ones that sound plausible.
export type Scene = {
  id: string
  // The course that teaches this, when the exam has a courses list. Absent otherwise.
  course?: string
  correct: string
  distractors: [string, string, string]
  scene: string
  constraint: string
  // Exam-guide section for a study-guide term the exam guide does not name.
  guide?: string
}

export type ExamMeta = {
  id: string
  // The vendor whose exam this is (quiz/vendors/<id>), when it has one.
  vendor?: string
  // Shown in the page header and the About page, such as "Generative AI Leader".
  title: string
  // The certification's full name, for the page description.
  certification: string
  // A short description of the exam, shown on the home page above Exam Structure.
  description: string
  // Static Pages-demo notice. The local Read Aloud page computes its notice from available reading sources.
  notice?: string
  // A yellow warning box on the home page above the description, such as an exam that is unfinished. Only an exam that sets it shows one.
  homeNotice?: string
  // Extra search keywords for the page's metadata, beside Google Cloud, Certification, Exam Prep and the title.
  keywords?: string[]
  // The Glossary and Flashcards group for a term the exam guide does not number, such as "Study guide".
  unnumberedLabel: string
  // The exam's official pages, when it names them: an exam with no certification has none.
  examPage?: string
  examGuide?: string
  // Extra footer links the exam has: its learning path, sample questions.
  links: { label: string; href: string }[]
  // Glossary terms no scene asks, such as a second name for a product that is not a rename.
  notAsked?: string[]
  // The exam's official learning path, when it has one: the home page's OFFICIAL LEARNING PATH button.
  learningPath?: string
  // The Practice exam's length, as the real exam's.
  exam: { questions: number; minutes: number }
  // Whether the exam has an official course to read aloud (the /read pages).
  reading: boolean
  // Maps a study section id (study.json) to its exam-guide section number.
  sectionOf: Record<string, string>
}

// One section of the exam guide: its number, title and share of the exam, in percent.
export type ExamSection = { id: number; title: string; weight: number }

export type Study = { sections: StudySection[]; questions: Question[] }

export type Exam = {
  meta: ExamMeta
  dir: string
  // The glossary and the sections, read from the exam's files when it loads. A glossary entry that cannot be read is
  // reported here, so the pages say so instead of the whole exam failing.
  glossary: ParseResult
  sections: ExamSection[]
  terms: string[]
  scenes: Scene[]
  study: Study
  // The learning path's courses for Read Aloud, from reading.json (format 1: courses.json). Empty when the exam has none.
  courses: Course[]
  // Courses of the same path that Read Aloud cannot read, each with the plain reason, from reading.json (format 1: courses.json).
  noReading: NoReading[]
}

// Where the Progress page keeps the exam this install serves. A test points it elsewhere.
export function settingFile(root: string = repoRoot()): string {
  return process.env.QUIZ_EXAM_SETTING_FILE || path.join(root, "quiz", "active-exam.json")
}

function isExamFolder(root: string, id: string): boolean {
  return ID_PATTERN.test(id) && existsSync(path.join(root, "exams", id, "exam.json"))
}

// Why an exam cannot be served, or null when it loads: every file of it, and its glossary parses, as the pages need.
function examProblem(root: string, id: string): string | null {
  try {
    const exam = loadExam(root, id)
    return exam.glossary.ok ? null : `its glossary has a row that cannot be read: ${exam.glossary.error}`
  } catch (error) {
    // Any file of the exam that does not load means the exam cannot be served, and the reason is the loader's own message.
    return `does not load: ${error instanceof Error ? error.message : String(error)}`
  }
}

// Why the exam chosen on the Progress page cannot be served, or null when nothing is chosen or the choice works. A choice
// that names an exam that is gone or broken is never replaced by another exam: the pages say which exam was asked for and
// what is wrong (owner, 10 Dec). The environment's exam (QUIZ_EXAM) has no such check: loadExam names its own problem.
export function selectedExamProblem(root: string = repoRoot()): string | null {
  let chosen: unknown
  try {
    chosen = JSON.parse(readFileSync(settingFile(root), "utf8"))
  } catch (error) {
    // No choice has been made yet.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null
    return `The saved choice of exam cannot be read: ${error instanceof Error ? error.message : String(error)}`
  }
  const id = (chosen as { exam?: unknown } | null)?.exam
  if (typeof id !== "string") return "The saved choice of exam names no exam."
  if (!isExamFolder(root, id)) return `The selected exam ${JSON.stringify(id)} is not in exams/.`
  const problem = examProblem(root, id)
  return problem === null ? null : `The selected exam ${JSON.stringify(id)} ${problem}`
}

// The exam this install serves: the one chosen on the Progress page, else QUIZ_EXAM, else the default. One exam at a time,
// for every device. A choice that cannot be served throws, naming the exam and what is wrong.
export function examId(root: string = repoRoot()): string {
  const problem = selectedExamProblem(root)
  if (problem !== null) throw new Error(problem)
  try {
    const chosen: unknown = JSON.parse(readFileSync(settingFile(root), "utf8"))
    return (chosen as { exam: string }).exam
  } catch {
    // No choice yet: the environment, else the default.
    return process.env.QUIZ_EXAM || DEFAULT_EXAM
  }
}

// Every exam in exams/, for the Progress page's switch.
export type ExamListing = { id: string; title: string; achievement?: { issuer: string; result: string } }

export function listExams(root: string = repoRoot()): ExamListing[] {
  const found: ExamListing[] = []
  for (const entry of readdirSync(path.join(root, "exams"), { withFileTypes: true })) {
    if (!entry.isDirectory() || !isExamFolder(root, entry.name)) continue
    try {
      const json = readJson(path.join(root, "exams", entry.name, "exam.json"))
      if (isV2(json)) {
        const meta = examJsonSchema.parse(json)
        // The folder is the id that loadExam reads it under, and a private exam inside exams/ would be committed and published.
        if (meta.id !== entry.name || meta.visibility === "private") continue
        found.push({ id: meta.id, title: meta.title, ...(meta.achievement ? { achievement: meta.achievement } : {}) })
        continue
      }
      const meta = checkMeta(json, entry.name)
      found.push({ id: meta.id, title: meta.title })
    } catch {
      // An exam that does not read is left out of the list; the exam test names what is wrong.
    }
  }
  return found.sort((a, b) => a.title.localeCompare(b.title))
}

// Switches the exam for every device. Only an exam that is in exams/ can be chosen.
export function setActiveExam(id: string, root: string = repoRoot()): boolean {
  if (!listExams(root).some((exam) => exam.id === id)) return false
  // An exam whose other files do not load would be saved and then refused by examId on every page, so the switch would say it worked.
  if (examProblem(root, id) !== null) return false
  const file = settingFile(root)
  // One name per call: two switches at once in one process must not share a temporary file.
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`
  writeFileSync(temporary, `${JSON.stringify({ exam: id })}\n`)
  renameSync(temporary, file)
  return true
}

export function examDir(root: string, id: string = examId(root)): string {
  // The id becomes a path, so it is a plain slug: no separators, no dots.
  if (!ID_PATTERN.test(id)) throw new Error(`QUIZ_EXAM "${id}" is not an exam name: use lower case words joined by hyphens`)
  return path.join(root, "exams", id)
}

const jsonCache = new Map<string, { stamp: number; value: unknown }>()

// Each request reads its exam, so a parsed file is reused until its modification time moves.
function readJson(file: string): unknown {
  const stamp = statSync(file).mtimeMs
  const hit = jsonCache.get(file)
  if (hit?.stamp === stamp) return hit.value
  const value: unknown = JSON.parse(readFileSync(file, "utf8"))
  jsonCache.set(file, { stamp, value })
  return value
}

function requireExamFile(dir: string, name: string): string {
  const file = path.join(dir, name)
  if (!existsSync(file)) throw new Error(`Exam ${path.basename(dir)} has no ${name}`)
  return file
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== ""
}

// An exam arrives by pull request, so every link in it must be https: a link is shown as an anchor, and an exam's
// text bundles are fetched by the Mac, so neither may name another scheme.
function isHttps(value: unknown): value is string {
  if (!isText(value)) return false
  try {
    return new URL(value).protocol === "https:"
  } catch {
    // Not a URL at all, so it is not an https link: the caller rejects the exam.
    return false
  }
}

function checkMeta(value: unknown, id: string): ExamMeta {
  const meta = value as Partial<ExamMeta> | null
  const sectionOf = meta?.sectionOf
  const ok =
    meta !== null &&
    typeof meta === "object" &&
    meta.id === id &&
    isText(meta.title) &&
    isText(meta.certification) &&
    isText(meta.description) &&
    isText(meta.unnumberedLabel) &&
    (meta.notice === undefined || isText(meta.notice)) &&
    (meta.homeNotice === undefined || isText(meta.homeNotice)) &&
    (meta.keywords === undefined || (Array.isArray(meta.keywords) && meta.keywords.every(isText))) &&
    isHttps(meta.examPage) &&
    isHttps(meta.examGuide) &&
    isHttps(meta.learningPath) &&
    typeof meta.reading === "boolean" &&
    Number.isInteger(meta.exam?.questions) &&
    Number.isInteger(meta.exam?.minutes) &&
    (meta.exam?.questions ?? 0) > 0 &&
    (meta.exam?.minutes ?? 0) > 0 &&
    Array.isArray(meta.links) &&
    meta.links.every((link) => isText(link?.label) && isHttps(link?.href)) &&
    sectionOf !== null &&
    typeof sectionOf === "object" &&
    Object.values(sectionOf).every(isText)
  if (!ok) throw new Error(`Exam ${id}: exam.json needs id "${id}", title, certification, description, unnumberedLabel, examPage, examGuide, learningPath, exam {questions, minutes}, reading, links and sectionOf`)
  return meta as ExamMeta
}

function readCourses(file: string, id: string): Course[] {
  return coursesFrom(readJson(file), id)
}

function readNoReading(file: string, id: string): NoReading[] {
  return noReadingFrom(readJson(file), id)
}

// An exam.json that names schemaVersion 2 is in format v2; one with no schemaVersion is format v1 (the migrator in vendors/google/legacy/).
function isV2(value: unknown): boolean {
  return typeof value === "object" && value !== null && (value as { schemaVersion?: unknown }).schemaVersion === 2
}

const EXAM_FILES = [...new Set(["exam.json", "scenes.json", "study.json", "courses.json", "terms.txt", "glossary.md", "sections.md", ...V2_FILES])]
const examCache = new Map<string, { stamp: string; exam: Exam }>()

function containsPrivateReadingRecord(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsPrivateReadingRecord)
  if (!value || typeof value !== "object") return false
  const record = value as Record<string, unknown>
  if (
    typeof record.pageId === "string" &&
    typeof record.title === "string" &&
    typeof record.text === "string" &&
    typeof record.savedAt === "string"
  ) return true
  return Object.values(record).some(containsPrivateReadingRecord)
}

function assertNoPrivateReadingFiles(dir: string, id: string): void {
  if (!existsSync(dir)) return
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) {
      throw new Error(`Exam ${id} must not contain linked files.`)
    }
    if (entry.isDirectory()) {
      if (/^private-readings?$/i.test(entry.name)) {
        throw new Error(`Exam ${id} must not contain private reading files.`)
      }
      assertNoPrivateReadingFiles(path.join(dir, entry.name), id)
    } else if (entry.isFile() && entry.name.endsWith(".json")) {
      const file = path.join(dir, entry.name)
      if (containsPrivateReadingRecord(readJson(file))) {
        throw new Error(`Exam ${id} must not contain private reading files.`)
      }
    }
  }
}

// An exam is read once and served from memory until one of its files changes: every page, route and exam check
// asks for it, and without this each ask read and parsed all of it again.
function examStamp(dir: string): string {
  return EXAM_FILES.map((name) => {
    try {
      const stat = statSync(path.join(dir, name))
      return `${stat.mtimeMs}:${stat.size}`
    } catch {
      // A file that is not there (reading.json, or courses.json in format 1, of an exam with no course) has no stamp; one that appears changes the key.
      return "-"
    }
  }).join("|")
}

// The name, size and modified time of everything under the exam folder, so a file added or changed anywhere in it,
// including one with an unrelated name, changes the stamp and gets the private-reading scan again.
function treeStamp(dir: string): string {
  const parts: string[] = []
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    // An exam folder that is not there has no stamp; readExam then says which file it lacks.
    return "-"
  }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const file = path.join(dir, entry.name)
    if (entry.isSymbolicLink()) parts.push(`${entry.name}:link`)
    else if (entry.isDirectory()) parts.push(`${entry.name}/{${treeStamp(file)}}`)
    else {
      const stat = statSync(file)
      parts.push(`${entry.name}:${stat.mtimeMs}:${stat.size}`)
    }
  }
  return parts.join(",")
}

export function loadExam(root: string, id: string = examId(root)): Exam {
  const dir = examDir(root, id)
  const stamp = `${examStamp(dir)}#${treeStamp(dir)}`
  const cached = examCache.get(dir)
  if (cached?.stamp === stamp) return cached.exam
  // Only an exam that is new or changed is scanned and parsed again.
  assertNoPrivateReadingFiles(dir, id)
  const exam = readExam(dir, id)
  examCache.set(dir, { stamp, exam })
  return exam
}

function readExam(dir: string, id: string): Exam {
  const metaData = readJson(requireExamFile(dir, "exam.json"))
  if (isV2(metaData)) {
    if ((metaData as { visibility?: unknown }).visibility === "private") throw new Error(`Exam ${id} says visibility "private" but is in exams/, which is committed and published: keep a private exam outside the repository`)
    return readExamV2(dir, id)
  }
  const scenes = readJson(requireExamFile(dir, "scenes.json"))
  const study = readJson(requireExamFile(dir, "study.json")) as Partial<Study> | null
  const meta = checkMeta(metaData, id)
  if (!Array.isArray(scenes)) throw new Error(`Exam ${id}: scenes.json must be a list`)
  if (!study || !Array.isArray(study.sections) || !Array.isArray(study.questions)) {
    throw new Error(`Exam ${id}: study.json needs sections and questions`)
  }
  const courses = meta.reading ? readCourses(requireExamFile(dir, "courses.json"), id) : []
  const noReading = meta.reading ? readNoReading(requireExamFile(dir, "courses.json"), id) : []
  const terms = readFileSync(requireExamFile(dir, "terms.txt"), "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
  return {
    // Format v1 was written for Google certifications only, so its exams name that vendor (the migrator writes the same).
    meta: { ...meta, vendor: "google" },
    dir,
    glossary: parseGlossary(readFileSync(requireExamFile(dir, "glossary.md"), "utf8")),
    sections: parseSections(readFileSync(requireExamFile(dir, "sections.md"), "utf8")),
    terms,
    scenes: scenes as Scene[],
    study: { sections: study.sections, questions: study.questions },
    courses,
    noReading,
  }
}

// The repo root as the running app finds it: the quiz is started from quiz/.
// QUIZ_ROOT points a test instance at a scratch copy of exams/, so a test can serve an exam the repo does not ship.
export function repoRoot(): string {
  return process.env.QUIZ_ROOT || path.resolve(process.cwd(), "..")
}

// The exam the running app serves. Pages read it per request.
export function activeExam(): Exam {
  return loadExam(repoRoot())
}
