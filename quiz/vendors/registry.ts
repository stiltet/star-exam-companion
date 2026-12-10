// The only place the vendors are listed. The app reaches a vendor's code through here, never by its folder (docs/architecture.md).
export { GENERIC_BRANDING, brandingFor, vendorOf, vendors } from "./registry-data.ts"

export { courseBundle as vendorCourseBundle } from "./google/reading/course-text.ts"
export { cleanLessonText, splitKnowledgeCheck } from "./google/reading/lesson-text.ts"
export { manifestFile, manifestProblem, readManifest, textHash } from "./google/reading/reading-crawl.ts"
export { knowledgeCheckLink } from "./google/reading/knowledge-check.ts"
export { coursePageUrl, reviewUrl } from "./google/reading/urls.ts"
export { migrateExams } from "./google/legacy/migrate.ts"

import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { examDir, examId, repoRoot } from "../lib/exam.ts"
import { checkGoogleReading } from "./google/reading/hosts.ts"

// Each vendor's check of the reading.json that names it as its source: the hosts the exam's courses may come from. A Map, not an object:
// the source is data, and a source called "constructor" or "toString" must not find a property every object inherits.
const readingChecks = new Map<string, (reading: unknown, id: string) => void>([["google", checkGoogleReading]])

// Throws when an exam's reading.json breaks the rules of the vendor it names, or names a vendor that reads nothing.
export function checkReading(reading: unknown, id: string): void {
  const source = (reading as { source?: unknown } | null)?.source
  const check = typeof source === "string" ? readingChecks.get(source) : undefined
  if (!check) throw new Error(`Exam ${id}: reading.json names the source ${JSON.stringify(source)}, which no vendor reads`)
  check(reading, id)
}

// What is wrong with the reading file of an exam, in the words of the vendor it names, or null when it has none or the vendor accepts
// it. The page layout asks this for the exam being served, so an exam that names no vendor, or hosts its vendor refuses, is shown as
// a named error instead of being read from.
export function readingProblem(root: string = repoRoot(), id: string = examId(root)): string | null {
  return readingFileProblem(examDir(root, id), id)
}

// The same answer for an exam folder wherever it is, public or private; exam:check asks it of every exam it checks.
export function readingFileProblem(dir: string, id: string): string | null {
  const file = path.join(dir, "reading.json")
  if (!existsSync(file)) return null
  try {
    checkReading(JSON.parse(readFileSync(file, "utf8")), id)
    return null
  } catch (error) {
    // Not swallowed: the vendor's refusal is the answer, and its own message is what the page shows.
    return error instanceof Error ? error.message : String(error)
  }
}
