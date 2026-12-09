// Where a Google exam's reading may come from. The Mac fetches a course's text from bundleBase and links to the course on `path`, so
// both must be on Google's own hosts: the public course bucket, and Google Skills.
const BUNDLE_SITE = "https://storage.googleapis.com/"
const COURSE_SITE = "https://www.skills.google/"

// Why a course list points off Google's hosts, or null when it does not.
export function courseHostsProblem(bundleBase: string, coursePath: string): string | null {
  if (bundleBase.startsWith(BUNDLE_SITE) && coursePath.startsWith(COURSE_SITE)) return null
  return `bundleBase must be on ${BUNDLE_SITE} and path on ${COURSE_SITE}`
}

// Checks a reading.json whose source is google, as the registry's checkReading dispatches it. It throws what the loader threw before
// the host rule left the generic code.
export function checkGoogleReading(reading: unknown, id: string): void {
  const data = reading as { path?: unknown; bundleBase?: unknown } | null
  if (typeof data?.bundleBase !== "string" || typeof data.path !== "string") throw new Error(`Exam ${id}: reading.json needs path and bundleBase`)
  const problem = courseHostsProblem(data.bundleBase, data.path)
  if (problem) throw new Error(`Exam ${id}: reading.json ${problem}`)
}
