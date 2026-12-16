import type { Bundle, Loaded } from "./reading-source.ts"
import type { Course } from "./reading-view.ts"
import { pageList } from "./reading.ts"
import { PrivateRecordError, privateReadingRoot, readPrivateReadings } from "./private-reading.ts"
import { cleanLessonText, manifestFile, manifestProblem, readManifest, readingProblem, splitKnowledgeCheck, textHash, vendorCourseBundle } from "../vendors/registry.ts"
import { repoRoot } from "./exam.ts"

// Where a course's text comes from: the vendor's public bundle, or the private copy kept on this server. The vendor's own reading code
// (its bundle, its lesson text rules and the crawl manifest the private copies are checked against) is reached through the registry.
export interface ReadingProvider {
  load(course: Course): Promise<Loaded>
}

export const vendorReadingProvider: ReadingProvider = {
  load: vendorCourseBundle,
}

// Why the exam's vendor will not read its reading file, or null. The one place the rest of lib asks, because lib never imports the registry.
export function readingRefusal(exam: string): string | null {
  return readingProblem(repoRoot(), exam)
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>]/g, (character) => {
    if (character === "&") return "&amp;"
    if (character === "<") return "&lt;"
    return "&gt;"
  })
}

// videos: the page ids of the course's video lessons. A video lesson is its title and a video stop, so Read Aloud gives it the same
// button as a video in a public reading; no transcript is kept.
export function privateBundle(records: Awaited<ReturnType<typeof readPrivateReadings>>, videos: Set<string> = new Set()): Bundle {
  const bundle: Bundle = { contentObjects: [], articles: [], blocks: [], components: [] }
  records.forEach((record, index) => {
    const article = `${record.pageId}-article`
    const block = `${record.pageId}-block`
    bundle.contentObjects.push({ _id: record.pageId, _type: "page", _sortOrder: index, title: record.title })
    bundle.articles.push({ _id: article, _parentId: record.pageId, _sortOrder: 0 })
    bundle.blocks.push({ _id: block, _parentId: article, _sortOrder: 0 })
    const lines = (text: string) => text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => `<p>${escapeHtml(line)}</p>`).join("")
    const cleaned = cleanLessonText(record.text)
    // A knowledge check is done on the vendor's site: it is left out and the page gets a button for it, where it stood. What follows it (the key
    // takeaway) is read, in an article of its own, since the rest of an article after a review is skipped.
    const check = splitKnowledgeCheck(cleaned)
    bundle.components.push({ _id: `${record.pageId}-text`, _parentId: block, _sortOrder: 0, _component: "text", body: lines(check ? check.before : cleaned) })
    if (check) {
      bundle.components.push({ _id: `${record.pageId}-check`, _parentId: block, _sortOrder: 1, _component: "mcq", _isQuestionType: true })
      if (check.after) {
        const later = `${record.pageId}-article-after`
        bundle.articles.push({ _id: later, _parentId: record.pageId, _sortOrder: 1 })
        bundle.blocks.push({ _id: `${record.pageId}-block-after`, _parentId: later, _sortOrder: 0 })
        bundle.components.push({ _id: `${record.pageId}-text-after`, _parentId: `${record.pageId}-block-after`, _sortOrder: 0, _component: "text", body: lines(check.after) })
      }
    }
    if (videos.has(record.pageId)) bundle.components.push({ _id: `${record.pageId}-video`, _parentId: block, _sortOrder: 1, _component: "videoStream" })
  })
  return bundle
}

// The saved readings in the order the manifest lists them. A reading the manifest does not list is kept, after the listed ones.
// No manifest: the saved order is left as it is.
export function orderByManifest<T extends { pageId: string }>(records: T[], manifest: { lessons: { pageId: string }[] } | null): T[] {
  if (!manifest) return records
  const rank = new Map<string, number>()
  manifest.lessons.forEach((lesson, index) => { if (!rank.has(lesson.pageId)) rank.set(lesson.pageId, index) })
  const unlisted = manifest.lessons.length
  return records
    .map((record, index) => ({ record, index }))
    .sort((a, b) => (rank.get(a.record.pageId) ?? unlisted) - (rank.get(b.record.pageId) ?? unlisted) || a.index - b.index)
    .map(({ record }) => record)
}

export const privateReadingProvider: ReadingProvider = {
  async load(course) {
    try {
      const records = await readPrivateReadings(course.examId, course.id)
      const manifest = await readManifest(manifestFile(privateReadingRoot(), course.examId, course.id)).catch(() => null)
      const trusted = manifest && manifestProblem(manifest) === null ? manifest : null
      // The vendor's page is the only source of order, and the crawl manifest is its saved copy. Without a trusted one no order can be proven.
      const bundle = privateBundle(orderByManifest(records, trusted), new Set((manifest?.lessons ?? []).filter((lesson) => lesson.kind === "video").map((lesson) => lesson.pageId)))
      // No ids: a private page's id is made by the capture, not by the vendor, so a link built from it would not exist.
      return { ok: true, bundle, pages: pageList(bundle), ids: [], lessonHrefs: Object.fromEntries((trusted?.lessons ?? []).map((lesson) => [lesson.pageId, lesson.href])), ...(trusted ? {} : { orderUnchecked: true as const }) }
    } catch (error) {
      // One damaged file must not take down the Read Aloud overview or the offline worker; the message names no text.
      return {
        ok: false,
        error: error instanceof Error ? error.message : "The private copies could not be read.",
        problem: error instanceof PrivateRecordError ? "record" : "folder",
      }
    }
  },
}

// A course of an exam whose reading file its vendor refuses (or that names no vendor) is not read, public or private, whichever page,
// route or build asks: the page layout shows the refusal, but the Night build and the offline worker reach the courses without it.
// The one place both providers are reached from, so the refusal cannot be skipped by choosing the other one.
export function courseBundle(course: Course): Promise<Loaded> {
  const refused = readingRefusal(course.examId)
  if (refused !== null) return Promise.resolve({ ok: false, error: refused })
  return (course.provider === "private" ? privateReadingProvider : vendorReadingProvider).load(course)
}

// True only when every private course given is fully and consistently captured: its crawl manifest is trusted (complete, so no crawl is running on it) and matches the saved readings one for one (a lesson with no saved text has no reading and does not block). A caller that deletes something derived from the readings (a spoken clip) asks this
// first, so a reading missing from a crawl that is still running is never taken for an unused one. A public course needs no crawl. Any
// doubt, an error included, answers false.
export async function crawlCompleteFor(courses: readonly Pick<Course, "id" | "examId" | "provider">[]): Promise<boolean> {
  try {
    for (const course of courses) {
      if (course.provider !== "private") continue
      const manifest = await readManifest(manifestFile(privateReadingRoot(), course.examId, course.id))
      if (!manifest || manifestProblem(manifest) !== null) return false
      const records = await readPrivateReadings(course.examId, course.id)
      // A lesson with no saved text (an empty or unreadable one) has no reading and so no clip: it must have no record, and it does not block.
      const saved = manifest.lessons.filter((lesson) => lesson.hash !== null)
      if (records.length !== saved.length) return false
      for (const record of records) {
        const lesson = saved.find((item) => item.pageId === record.pageId)
        if (!lesson || lesson.hash !== textHash(record.text)) return false
      }
    }
    return true
  } catch {
    // Dropping the error is safe: false only means "not sure", which makes the caller delete nothing.
    return false
  }
}
