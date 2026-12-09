// The only place the vendors are listed. The app reaches a vendor's code through here, never by its folder (docs/architecture.md).
export { GENERIC_BRANDING, brandingFor, vendorOf, vendors } from "./registry-data.ts"

export { courseBundle as vendorCourseBundle } from "./google/reading/course-text.ts"
export { cleanLessonText, splitKnowledgeCheck } from "./google/reading/lesson-text.ts"
export { manifestFile, manifestProblem, readManifest, textHash } from "./google/reading/reading-crawl.ts"
export { knowledgeCheckLink } from "./google/reading/knowledge-check.ts"
export { coursePageUrl, reviewUrl } from "./google/reading/urls.ts"

import { checkGoogleReading } from "./google/reading/hosts.ts"

// Each vendor's check of the reading.json that names it as its source: the hosts the exam's courses may come from.
const readingChecks: Record<string, (reading: unknown, id: string) => void> = { google: checkGoogleReading }

// Throws when an exam's reading.json breaks the rules of the vendor it names, or names a vendor that reads nothing.
export function checkReading(reading: unknown, id: string): void {
  const source = (reading as { source?: unknown } | null)?.source
  const check = typeof source === "string" ? readingChecks[source] : undefined
  if (!check) throw new Error(`Exam ${id}: reading.json names the source ${JSON.stringify(source)}, which no vendor reads`)
  check(reading, id)
}
