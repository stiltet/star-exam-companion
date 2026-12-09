// Where Google Skills keeps a course: its public page, the readings' ids on it, its review links and the public bundle files.
import { PARTS } from "../../../lib/reading-source.ts"
import type { Course } from "../../../lib/reading-view.ts"

// The course's public page on Google Skills, which lists its readings in order.
export function coursePageUrl(course: Pick<Course, "template">): string {
  return `https://www.skills.google/course_templates/${course.template}`
}

// The reading pages' ids on Google Skills, in the order the course page lists them.
export function readingIds(coursePage: string, course: Course): string[] {
  const found = coursePage.matchAll(new RegExp(`/course_templates/${course.template}/html_bundles/(\\d+)`, "g"))
  return [...new Set([...found].map((match) => match[1] ?? ""))].filter(Boolean)
}

// Where the owner does a reading's review, so Google ticks it off: the reading itself when
// the course page lists as many readings as the bundle has pages, else the course.
// direct says which one it is, so the button can say when it only reaches the course.
export function reviewUrl(course: Course, ids: string[], pageCount: number, pageIndex: number): { url: string; direct: boolean } {
  const id = ids.length === pageCount ? ids[pageIndex] : undefined
  return id
    ? { url: `${course.path}/course_templates/${course.template}/html_bundles/${id}`, direct: true }
    : { url: `${course.path}/course_templates/${course.template}`, direct: false }
}

// A Rise course's one file; its folder already names the language, so the path ends there.
export function riseUrl(course: Course): string {
  return `${course.bundleBase}/${bundleFolder(course)}/runtime-data.js`
}

export function bundleUrl(course: Course, part: (typeof PARTS)[number]): string {
  return `${course.bundleBase}/${bundleFolder(course)}/course/en/${part}.json`
}

function bundleFolder(course: Course): string {
  if (!course.folder) throw new Error(`Course ${course.id} has no public bundle folder.`)
  return course.folder.split("/").map(encodeURIComponent).join("/")
}
