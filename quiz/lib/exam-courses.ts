import type { Course } from "./reading-view.ts"

// A course of the learning path with nothing the quiz can read aloud: the Read Aloud page lists it and says why.
export type NoReading = { id: string; template: string; title: string; why: string }

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== ""
}

// reading.json (format 2) or courses.json (format 1): { path, bundleBase, courses: [{ id, template, title, provider?, folder?, format? }] }.
// `file` is the name an error gives, so an author is sent to the file they have.
export function coursesFrom(value: unknown, id: string, file = "reading.json"): Course[] {
  const data = value as { path?: unknown; bundleBase?: unknown; courses?: unknown } | null
  const list = data?.courses
  const coursePath = data?.path
  const bundleBase = data?.bundleBase
  if (!data || !isText(coursePath) || !isText(bundleBase) || !Array.isArray(list) || list.length === 0) {
    throw new Error(`Exam ${id}: ${file} needs path, bundleBase and a list of courses`)
  }
  // Which hosts bundleBase and path may be on is the vendor's rule (checkReading in the registry), since it differs from vendor to vendor.
  const seen = new Set<string>()
  return list.map((entry: Partial<Course> | null) => {
    if (entry === null || typeof entry !== "object") throw new Error(`Exam ${id}: every course in ${file} must be an object with an id, a template and a title`)
    const provider = entry.provider ?? "google"
    if (provider !== "google" && provider !== "private") {
      throw new Error(`Exam ${id}: a course provider in ${file} can only be "google" or "private"`)
    }
    if (!isText(entry.id) || !/^\d+$/.test(entry.id) || !isText(entry.template) || !/^\d+$/.test(entry.template) || !isText(entry.title)) {
      throw new Error(`Exam ${id}: a course in ${file} needs a numeric id and template and a title`)
    }
    if (provider === "google" && !isText(entry.folder)) {
      throw new Error(`Exam ${id}: a Google course in ${file} needs a folder`)
    }
    if (entry.folder !== undefined && !isText(entry.folder)) {
      throw new Error(`Exam ${id}: a course folder in ${file} must be non-empty text`)
    }
    if (provider === "private" && entry.folder !== undefined) {
      throw new Error(`Exam ${id}: a private course in ${file} cannot have a public bundle folder`)
    }
    if (entry.folder?.split("/").some((part) => part === "" || part === "." || part === "..")) throw new Error(`Exam ${id}: a course folder in ${file} may not contain empty, . or .. parts`)
    if (seen.has(entry.id)) throw new Error(`Exam ${id}: course id ${entry.id} repeats in ${file}`)
    if (entry.format !== undefined && entry.format !== "rise") throw new Error(`Exam ${id}: a course format in ${file} can only be "rise"`)
    if (provider === "private" && entry.format !== undefined) throw new Error(`Exam ${id}: a private course in ${file} cannot have a public bundle format`)
    seen.add(entry.id)
    const course: Course = {
      id: entry.id,
      template: entry.template,
      title: entry.title,
      examId: id,
      provider,
      bundleBase,
      path: coursePath,
      ...(entry.folder ? { folder: entry.folder } : {}),
    }
    return entry.format ? { ...course, format: entry.format } : course
  })
}

// The reading file may also hold `noReading`: [{ id, template, title, why }], the path's courses that have no text to read.
export function noReadingFrom(value: unknown, id: string, file = "reading.json"): NoReading[] {
  const data = value as { noReading?: unknown; courses?: { id?: unknown }[] } | null
  const list = data?.noReading
  if (list === undefined) return []
  if (!Array.isArray(list)) throw new Error(`Exam ${id}: noReading in ${file} must be a list`)
  const taken = new Set(data?.courses?.map((course) => String(course.id)))
  return list.map((entry: Partial<NoReading> | null) => {
    if (entry === null || typeof entry !== "object") throw new Error(`Exam ${id}: every noReading course in ${file} must be an object`)
    if (!isText(entry.id) || !/^\d+$/.test(entry.id) || !isText(entry.template) || !/^\d+$/.test(entry.template) || !isText(entry.title) || !isText(entry.why)) {
      throw new Error(`Exam ${id}: a noReading course in ${file} needs a numeric id and template, a title and a why`)
    }
    if (taken.has(entry.id)) throw new Error(`Exam ${id}: course id ${entry.id} repeats in ${file}`)
    taken.add(entry.id)
    return { id: entry.id, template: entry.template, title: entry.title, why: entry.why }
  })
}
