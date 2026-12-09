// Planning which Read Aloud pages to mark as read from the learner's fetched Google Skills progress. Pure parts only: no browser, no
// file access, so every rule is a plain Node test. Nothing here knows an exam: courses, pages and units come in as arguments.
import type { ScoreLine } from "../../../lib/learn.ts"
import { pagesRead } from "../../../lib/read-marks.ts"
import type { PageSummary, Reading } from "../../../lib/reading-view.ts"

// A page of only a video: its text is nothing but headings or the page's own title, it has no review, and at least one video sits in it.
export function isVideoOnly(read: Reading | null, title: string): boolean {
  return read !== null && !read.review && read.videoAt.length > 0 && read.paragraphs.every((paragraph) => paragraph.heading || same(paragraph.text, title))
}

const same = (a: string, b: string): boolean => norm(a) === norm(b)

const norm = (text: string): string => text.trim().replace(/\s+/g, " ").toLowerCase()

// Items grouped by their normalised title, each group in the order given (the course's own order). An empty title names nothing, so it
// groups nothing: a page or a unit with no title is never paired.
const byTitle = <T>(items: readonly T[], title: (item: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const key = norm(title(item))
    if (key === "") continue
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  return groups
}

// Sorts one course's candidates: a video-only page, not read yet, whose unit on Google Skills has the same title and is done. The match is
// by title and, when a title is repeated, by position: the n-th page of a title is the n-th unit of that title, both in the course's own
// order. When a title does not appear as many times among the units as among the pages, position cannot be trusted, and a mark is
// permanent, so such a page (with a done unit of its title) is set aside as ambiguous and never marked. Position also means nothing when the
// order of the pages is not proven to be Google's (`orderTrusted` false: a private copy with no trusted crawl manifest): then a repeated
// title is ambiguous too, and only a title that appears once is paired. A unit with no page, a page with no unit, a page with text and a
// page already read (whenever, however) are left alone.
function sortCandidates(
  pages: readonly (PageSummary & { videoOnly: boolean })[],
  units: readonly { name: string; done: boolean }[],
  alreadyRead: ReadonlySet<string>,
  orderTrusted = true,
): { mark: string[]; ambiguous: string[] } {
  const unitGroups = byTitle(units, (unit) => unit.name)
  const mark = new Set<string>()
  const ambiguous = new Set<string>()
  for (const [title, group] of byTitle(pages, (page) => page.title)) {
    const matching = unitGroups.get(title) ?? []
    group.forEach((page, position) => {
      if (!page.videoOnly || alreadyRead.has(page.id) || !matching.some((unit) => unit.done)) return
      if (matching.length !== group.length || (!orderTrusted && group.length > 1)) ambiguous.add(page.id)
      else if (matching[position]?.done) mark.add(page.id)
    })
  }
  // Both lists in the course's page order.
  return { mark: pages.filter((page) => mark.has(page.id)).map((page) => page.id), ambiguous: pages.filter((page) => ambiguous.has(page.id)).map((page) => page.id) }
}

// The pages to mark as read in one course (see sortCandidates).
export function videoPagesToMark(
  pages: readonly (PageSummary & { videoOnly: boolean })[],
  units: readonly { name: string; done: boolean }[],
  alreadyRead: ReadonlySet<string>,
  orderTrusted = true,
): string[] {
  return sortCandidates(pages, units, alreadyRead, orderTrusted).mark
}

// What one fetched course gives: its Google Skills template id (from the path page) and its units.
// A unit's `kind` is the card's own type word; a quiz or a lab is never the unit of a reading page.
export type FetchedCourse = { template: number; units: readonly { name: string; done: boolean; kind?: string }[] }

// One exam course's reading, as the planner needs it: its pages, each with its reading (null when the page has none).
export type CourseReading = { ok: true; pages: readonly PageSummary[]; page: (id: string) => Reading | null; orderUnchecked?: boolean } | { ok: false; error: string }

// The planner's view of what the reading loader answered: its pages, the reading of one page, and whether the page order is unproven
// (a private copy with no trusted crawl manifest). Kept apart from the fetch script (which runs on import) so the mapping, the flag included, is a plain test; the script's one-line closure over the bundle is the only part it leaves.
export function toCourseReading(
  loaded: { ok: true; pages: readonly PageSummary[]; orderUnchecked?: true } | { ok: false; error: string },
  readingOf: (id: string) => Reading | null,
): CourseReading {
  return loaded.ok ? { ok: true, pages: loaded.pages, page: readingOf, orderUnchecked: loaded.orderUnchecked === true } : { ok: false, error: loaded.error }
}

export type CourseMarks = { course: string; title: string; marked: string[]; note?: string }

// How many courses load at once: each load is about five requests to Google, so the bound keeps the total polite. It is the same
// figure as the fetch's course pages.
export const LOAD_AT_ONCE = 10

type ExamCourse = { id: string; title: string; template: string }
type Load = (course: ExamCourse) => Promise<CourseReading>

// One course's marks. Never throws: a course that cannot be read is reported in its note and marks nothing.
async function planCourse(course: ExamCourse, fetched: FetchedCourse, load: Load, lines: ScoreLine[]): Promise<CourseMarks> {
  const out = { course: course.id, title: course.title }
  try {
    const loaded = await load(course)
    if (!loaded.ok) return { ...out, marked: [], note: `reading text could not be loaded (${loaded.error.split("\n")[0]}), so nothing to mark` }
    const pages = loaded.pages.map((page) => ({ ...page, videoOnly: isVideoOnly(loaded.page(page.id), page.title) }))
    // Only lessons and videos can be the unit of a reading page: a quiz or a lab with the same name must not take its place.
    const units = fetched.units.filter((unit) => unit.kind !== "quiz" && unit.kind !== "lab")
    const { mark, ambiguous } = sortCandidates(pages, units, pagesRead(lines, course.id), loaded.orderUnchecked !== true)
    const skipped = ambiguous.length === 0 ? {} : { note: `${ambiguous.length} video ${ambiguous.length === 1 ? "page" : "pages"} left unmarked: their title is repeated and the order cannot be trusted, or appears a different number of times as pages and as units` }
    return { ...out, marked: mark, ...skipped }
  } catch (error) {
    // Reported, not dropped: the message goes into this course's note, which the fetch prints, and the other courses still count.
    return { ...out, marked: [], note: `could not be read (${error instanceof Error ? error.message.split("\n")[0] : String(error)})` }
  }
}

// For every fetched course that is a course of the exam (matched by template id), the video-only pages to mark as read. A course
// that is not in the exam is left out. The courses are independent, so they load side by side, at most LOAD_AT_ONCE at a time, and the
// result keeps the exam's order.
export async function planVideoMarks(input: { examCourses: readonly ExamCourse[]; fetched: readonly FetchedCourse[]; load: Load; lines: ScoreLine[] }): Promise<CourseMarks[]> {
  const matched = input.examCourses.flatMap((course) => {
    const fetched = input.fetched.find((entry) => String(entry.template) === course.template)
    return fetched ? [{ course, fetched }] : []
  })
  const results: CourseMarks[] = []
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < matched.length) {
      const index = next
      next += 1
      const entry = matched[index]
      if (entry) results[index] = await planCourse(entry.course, entry.fetched, input.load, input.lines)
    }
  }
  await Promise.all(Array.from({ length: Math.min(LOAD_AT_ONCE, matched.length) }, worker))
  return results
}
