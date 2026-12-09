import { pageList } from "./reading.ts"
import type { Bundle, Loaded } from "./reading-source.ts"
import type { Course, PageSummary } from "./reading-view.ts"

// A public course's text, kept in memory for a day so a page load never waits on the vendor. The text belongs to the vendor, so the
// Mac keeps it in memory only, never on its disk; only its spoken clips are cached, in their own pool (READING_POOL in say.ts). The
// owner's phone stores the rendered reading pages in its service worker, so they open offline. What a vendor supplies is how a course
// is addressed (key), its text (bundle) and the ids of its readings on the vendor's site (ids); the caching is the same for all.
const DAY_MS = 24 * 60 * 60 * 1000
// After a failure, the next attempt waits this long: a vendor outage must not make every page load wait for a 15 s timeout.
export const RETRY_MS = 5 * 60 * 1000
// A course never read before that fails is remembered this long: the next request answers at once instead of waiting for another
// timeout, and Try again soon reaches the vendor again.
export const FAILED_MS = 30 * 1000

type Entry = { at: number; bundle: Bundle; pages: PageSummary[]; ids: string[]; idsAt: number }

export type CourseSource = {
  // Two exams may list the same vendor course with different bundles, so what tells them apart is part of the key.
  key(course: Course): string
  bundle(course: Course): Promise<Bundle>
  // Empty when the vendor's page cannot be read: each review button then goes to the course instead and says so.
  ids(course: Course): Promise<string[]>
  // Why a course must not be fetched at all (an address that is not the vendor's), or null. Checked before anything is fetched.
  problem?(course: Course): string | null
}

function loaded(entry: Entry): Loaded {
  return { ok: true, bundle: entry.bundle, pages: entry.pages, ids: entry.ids }
}

export function courseCache(source: CourseSource): { courseBundle(course: Course): Promise<Loaded>; clear(): void } {
  const cache = new Map<string, Entry>()
  const failed = new Map<string, { at: number; error: string }>()
  // One load per course at a time: pages opened together share it instead of each asking the vendor.
  const loading = new Map<string, Promise<Loaded>>()

  async function load(course: Course, kept: Entry | undefined): Promise<Loaded> {
    try {
      const problem = source.problem?.(course) ?? null
      if (problem) throw new Error(`Course ${course.id}: ${problem}`)
      const [found, bundle] = await Promise.all([source.ids(course), source.bundle(course)])
      const now = Date.now()
      const entry: Entry = { at: now, bundle, pages: pageList(bundle), ids: found, idsAt: now }
      cache.set(source.key(course), entry)
      failed.delete(source.key(course))
      return loaded(entry)
    } catch (error) {
      if (kept) {
        // A stale copy beats none: the vendor being down should not silence a course read yesterday. Try again after RETRY_MS, not on every request.
        kept.at = Date.now() - DAY_MS + RETRY_MS
        return loaded(kept)
      }
      const reason = error instanceof Error ? error.message : String(error)
      failed.set(source.key(course), { at: Date.now(), error: reason })
      return { ok: false, error: reason }
    }
  }

  return {
    // The course's bundle, its readings and their ids on the vendor's site, or why it could not be read.
    async courseBundle(course) {
      const key = source.key(course)
      const kept = cache.get(key)
      const now = Date.now()
      if (kept && now - kept.at < DAY_MS) {
        // A course page that failed once is asked again after RETRY_MS, not kept empty for a day.
        if (kept.ids.length === 0 && now - kept.idsAt >= RETRY_MS) {
          kept.idsAt = now
          kept.ids = await source.ids(course)
        }
        return loaded(kept)
      }
      const recent = kept ? undefined : failed.get(key)
      if (recent && now - recent.at < FAILED_MS) return { ok: false, error: recent.error }
      let run = loading.get(key)
      if (!run) {
        run = load(course, kept).finally(() => loading.delete(key))
        loading.set(key, run)
      }
      return run
    },
    // For tests: forget every course, as a restarted quiz would.
    clear() {
      cache.clear()
      loading.clear()
      failed.clear()
    },
  }
}
