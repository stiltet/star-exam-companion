import { courseCache, FAILED_MS, RETRY_MS } from "../../../lib/course-cache.ts"
import { courseHostsProblem } from "./hosts.ts"
import { bundleUrl, coursePageUrl, readingIds, riseUrl } from "./urls.ts"
import { PARTS, type Bundle } from "../../../lib/reading-source.ts"
import type { Course } from "../../../lib/reading-view.ts"
import { decodeRise, riseBundle } from "./rise.ts"

// Each course's bundle, read from Google. The caching around it (a day in memory, retry and failure memory) is the generic
// course cache in lib; what is Google's is where a course's text lives and how its files are read.
export { FAILED_MS, RETRY_MS }

async function part(course: Course, name: (typeof PARTS)[number]): Promise<Bundle[typeof name]> {
  const response = await fetch(bundleUrl(course, name), { cache: "no-store", signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`Google answered ${response.status} for ${name}.json`)
  // No size cap: the host and paths are fixed (Google's own course bucket), never user input.
  const data: unknown = await response.json()
  if (!Array.isArray(data)) throw new Error(`${name}.json is not a list`)
  return data
}

// A course's text as the reader's four lists: its four JSON files, or one Rise file turned into them.
async function bundleOf(course: Course): Promise<Bundle> {
  if (course.format === "rise") {
    const response = await fetch(riseUrl(course), { cache: "no-store", signal: AbortSignal.timeout(30_000) })
    if (!response.ok) throw new Error(`Google answered ${response.status} for runtime-data.js`)
    return riseBundle(decodeRise(await response.text()))
  }
  const [contentObjects, articles, blocks, components] = await Promise.all(PARTS.map((name) => part(course, name)))
  return { contentObjects: contentObjects!, articles: articles!, blocks: blocks!, components: components! }
}

// The readings' ids on Google Skills, for the review links; none when the page cannot be read,
// and then each review button goes to the course instead and says so.
async function ids(course: Course): Promise<string[]> {
  try {
    const response = await fetch(coursePageUrl(course), { cache: "no-store", signal: AbortSignal.timeout(15_000) })
    return response.ok ? readingIds(await response.text(), course) : []
  } catch {
    // Safe to drop: no ids means the course-page fallback, and the ids are asked for again later.
    return []
  }
}

// Two exams may list the same Skills number with different bundles, so the folder is part of the key. So are the two addresses the
// host check reads: a course the check refuses must not share an entry, or a refusal, with a course on Google's hosts.
function key(course: Course): string {
  if (!course.folder) throw new Error(`Course ${course.id} has no public bundle folder.`)
  // A list as JSON, not fields joined by a colon: "1" with folder "T:x" and "1:T" with folder "x" join to the same text. The format is
  // part of it: it decides which files are fetched, so two formats of the same fields are two bundles.
  return JSON.stringify([course.template, course.folder, course.bundleBase, course.path, course.format ?? null])
}

// Nothing is fetched from a bucket that is not Google's, whatever the exam's file says.
function problem(course: Course): string | null {
  return courseHostsProblem(course.bundleBase, course.path)
}

const cache = courseCache({ key, bundle: bundleOf, ids, problem })

export const courseBundle = cache.courseBundle
export const clearCourseCache = cache.clear
