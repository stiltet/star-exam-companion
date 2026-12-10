import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { coursesFrom, noReadingFrom } from "../../../lib/exam-courses.ts"
import type { Exam, ExamMeta, Scene, Study } from "../../../lib/exam.ts"
import { parseSections } from "../../../lib/learn.ts"
import { parseGlossary } from "./glossary-md.ts"

// Reads an exam folder in format v1 (exam.json with no schemaVersion, glossary.md, sections.md, courses.json): the format before
// the schema existed, written for Google certifications only. The shared loader no longer reads it. This reader is what the migrator's
// deep-equal test compares format v2 against, and `pnpm exam:migrate` is how a v1 folder becomes v2.

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== ""
}

function isHttps(value: unknown): value is string {
  if (!isText(value)) return false
  try {
    return new URL(value).protocol === "https:"
  } catch {
    // Not a URL at all, so it is not an https link: the caller rejects the exam.
    return false
  }
}

function readJson(dir: string, name: string): unknown {
  const file = path.join(dir, name)
  if (!existsSync(file)) throw new Error(`Exam ${path.basename(dir)} has no ${name}`)
  return JSON.parse(readFileSync(file, "utf8"))
}

function readText(dir: string, name: string): string {
  const file = path.join(dir, name)
  if (!existsSync(file)) throw new Error(`Exam ${path.basename(dir)} has no ${name}`)
  return readFileSync(file, "utf8")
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

export function readExamV1(dir: string, id: string): Exam {
  const meta = checkMeta(readJson(dir, "exam.json"), id)
  const scenes = readJson(dir, "scenes.json")
  const study = readJson(dir, "study.json") as Partial<Study> | null
  if (!Array.isArray(scenes)) throw new Error(`Exam ${id}: scenes.json must be a list`)
  if (!study || !Array.isArray(study.sections) || !Array.isArray(study.questions)) {
    throw new Error(`Exam ${id}: study.json needs sections and questions`)
  }
  const courses = meta.reading ? coursesFrom(readJson(dir, "courses.json"), id, "courses.json") : []
  const noReading = meta.reading ? noReadingFrom(readJson(dir, "courses.json"), id, "courses.json") : []
  const terms = readText(dir, "terms.txt")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
  return {
    // Format v1 was written for Google certifications only, so its exams name that vendor (the migrator writes the same).
    meta: { ...meta, vendor: "google", language: "en", visibility: "public" },
    dir,
    glossary: parseGlossary(readText(dir, "glossary.md")),
    sections: parseSections(readText(dir, "sections.md")),
    terms,
    scenes: scenes as Scene[],
    study: { sections: study.sections, questions: study.questions },
    courses,
    noReading,
  }
}
