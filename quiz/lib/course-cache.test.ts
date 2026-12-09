import assert from "node:assert/strict"
import test, { afterEach, beforeEach } from "node:test"
import { courseCache, FAILED_MS, RETRY_MS, type CourseSource } from "./course-cache.ts"
import type { Bundle } from "./reading-source.ts"
import type { Course } from "./reading-view.ts"

// The cache around a source's text, with a made-up source: the cache never reaches a vendor, and each test starts cold with its own clock.
const realNow = Date.now
let clock = 1_000_000
const DAY_MS = 24 * 60 * 60 * 1000

beforeEach(() => {
  clock = 1_000_000
  Date.now = () => clock
})

afterEach(() => {
  Date.now = realNow
})

const course = (id: string): Course => ({ id, template: id, title: id, examId: "made-up", provider: "google", folder: id, bundleBase: "https://example.test/", path: "https://example.test/c" })

const bundle: Bundle = {
  contentObjects: [{ _id: "p", _type: "page", _sortOrder: 0, title: "Made-up page" }],
  articles: [{ _id: "a", _parentId: "p", _sortOrder: 0 }],
  blocks: [{ _id: "b", _parentId: "a", _sortOrder: 0 }],
  components: [{ _id: "c", _parentId: "b", _sortOrder: 0, _component: "text", body: "<p>Made-up sentence.</p>" }],
}

// A source that counts what it was asked, and fails on demand.
function made(options: { fail?: () => boolean; ids?: string[]; problem?: (course: Course) => string | null } = {}) {
  const asked = { bundle: 0, ids: 0 }
  const source: CourseSource = {
    key: (entry) => entry.id,
    async bundle() {
      asked.bundle++
      if (options.fail?.()) throw new Error("the source is down")
      return bundle
    },
    async ids() {
      asked.ids++
      return options.ids ?? ["1"]
    },
    ...(options.problem ? { problem: options.problem } : {}),
  }
  return { asked, cache: courseCache(source) }
}

test("a course is asked for once a day and then served from memory", async () => {
  const { asked, cache } = made()
  const first = await cache.courseBundle(course("one"))
  assert.equal(first.ok, true)
  if (first.ok) assert.deepEqual(first.pages, [{ id: "p", title: "Made-up page" }])
  clock += DAY_MS - 1
  await cache.courseBundle(course("one"))
  assert.equal(asked.bundle, 1, "still the first copy")
  clock += 1
  await cache.courseBundle(course("one"))
  assert.equal(asked.bundle, 2, "read again after a day")
})

test("courses with different keys are cached apart, and pages opened together share one load", async () => {
  const { asked, cache } = made()
  await Promise.all([cache.courseBundle(course("one")), cache.courseBundle(course("one"))])
  assert.equal(asked.bundle, 1, "one load for two requests")
  await cache.courseBundle(course("two"))
  assert.equal(asked.bundle, 2, "another course is another entry")
})

test("a course never read that fails is not asked again for FAILED_MS, then is", async () => {
  let down = true
  const { asked, cache } = made({ fail: () => down })
  assert.equal((await cache.courseBundle(course("one"))).ok, false)
  down = false
  clock += FAILED_MS - 1
  assert.equal((await cache.courseBundle(course("one"))).ok, false, "answered from the memory of the failure")
  assert.equal(asked.bundle, 1)
  clock += 1
  assert.equal((await cache.courseBundle(course("one"))).ok, true)
})

test("after a day a failed refresh serves yesterday's copy and tries again after RETRY_MS", async () => {
  let down = false
  const { asked, cache } = made({ fail: () => down })
  await cache.courseBundle(course("one"))
  down = true
  clock += DAY_MS
  const stale = await cache.courseBundle(course("one"))
  assert.equal(stale.ok, true, "yesterday's copy beats none")
  assert.equal(asked.bundle, 2)
  await cache.courseBundle(course("one"))
  assert.equal(asked.bundle, 2, "not asked again on the next request")
  clock += RETRY_MS
  await cache.courseBundle(course("one"))
  assert.equal(asked.bundle, 3, "asked again after RETRY_MS")
})

test("a course whose ids were empty is asked for them again after RETRY_MS", async () => {
  const { asked, cache } = made({ ids: [] })
  await cache.courseBundle(course("one"))
  await cache.courseBundle(course("one"))
  assert.equal(asked.ids, 1, "not asked again at once")
  clock += RETRY_MS
  await cache.courseBundle(course("one"))
  assert.equal(asked.ids, 2)
})

test("a course the source refuses is never fetched, and clear forgets what was kept", async () => {
  const refused = made({ problem: () => "the address is not the vendor's" })
  const result = await refused.cache.courseBundle(course("one"))
  assert.deepEqual(result, { ok: false, error: "Course one: the address is not the vendor's" })
  assert.deepEqual(refused.asked, { bundle: 0, ids: 0 })

  const { asked, cache } = made()
  await cache.courseBundle(course("one"))
  cache.clear()
  await cache.courseBundle(course("one"))
  assert.equal(asked.bundle, 2, "read again after clear")
})
