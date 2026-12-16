import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { pageList, reading } from "./reading.ts"
import { courseBundle, privateBundle } from "./reading-provider.ts"
import { clearCourseCache } from "../vendors/google/reading/course-text.ts"
import { loadExam } from "./exam.ts"
import { testRoot } from "./test-exam.ts"

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
  clearCourseCache()
})

test("the Google provider keeps the synthetic reading output of the public exam", async () => {
  const data = {
    contentObjects: [{ _id: "p", _type: "page", _sortOrder: 0, title: "Synthetic page" }],
    articles: [{ _id: "a", _parentId: "p", _sortOrder: 0 }],
    blocks: [{ _id: "b", _parentId: "a", _sortOrder: 0 }],
    components: [{ _id: "c", _parentId: "b", _sortOrder: 0, _component: "text", displayTitle: "Synthetic heading", body: "<p>Synthetic sentence.</p>" }],
  }
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input)
    if (/\/course_templates\/\d+$/.test(url)) return new Response("")
    const part = url.split("/").at(-1)?.replace(/\.json$/, "") as keyof typeof data
    return Response.json(data[part])
  }) as typeof fetch

  const results = []
  // The Agentic Architect exam has no public course any more: all its courses are captured from Google Skills by the crawl.
  for (const id of ["generative-ai-leader"]) {
    const course = loadExam(testRoot, id).courses.find((entry) => entry.format !== "rise")
    assert.ok(course, `${id} has a bundle-backed course`)
    clearCourseCache()
    const loaded = await courseBundle(course)
    assert.equal(loaded.ok, true)
    if (!loaded.ok) continue
    results.push({ pages: pageList(loaded.bundle), reading: reading(loaded.bundle, "p") })
  }

  assert.deepEqual(results, [
    {
      pages: [{ id: "p", title: "Synthetic heading" }],
      reading: {
        title: "Synthetic heading",
        paragraphs: [{ text: "Synthetic heading", heading: true }, { text: "Synthetic sentence.", heading: false }],
        review: false,
        reviewAt: [],
        videoAt: [],
      },
    },
  ])
})

test("a private video lesson is its title and a video stop, and no transcript", async (t) => {
  const { mkdtemp, rm } = await import("node:fs/promises")
  const { tmpdir } = await import("node:os")
  const path = await import("node:path")
  const { savePrivateReading, privateReadingRoot } = await import("./private-reading.ts")
  const { manifestFile, writeManifest } = await import("../vendors/google/reading/reading-crawl.ts")
  const base = await mkdtemp(path.join(tmpdir(), "video-provider-"))
  const before = process.env.QUIZ_PRIVATE_DIR
  process.env.QUIZ_PRIVATE_DIR = path.join(base, "private")
  t.after(async () => {
    if (before === undefined) delete process.env.QUIZ_PRIVATE_DIR
    else process.env.QUIZ_PRIVATE_DIR = before
    await rm(base, { recursive: true, force: true })
  })
  await savePrivateReading("video-test", "1", { pageId: "11", title: "A made-up reading", text: "A made-up reading sentence that is long enough to count." })
  await savePrivateReading("video-test", "1", { pageId: "22", title: "A made-up video", text: "A made-up video" })
  await writeManifest(manifestFile(privateReadingRoot(), "video-test", "1"), {
    checkedAt: "2026-01-01T00:00:00.000Z",
    lessons: [
      { title: "A made-up reading", href: "/course_templates/9/html_bundles/11", pageId: "11", hash: "x" },
      { title: "A made-up video", href: "/course_templates/9/video/22", pageId: "22", kind: "video", hash: "y" },
    ],
  })
  const course = { ...loadExam(testRoot, "agentic-architect").courses[0]!, id: "1", examId: "video-test", provider: "private" as const }
  const loaded = await courseBundle(course)
  assert.equal(loaded.ok, true)
  if (!loaded.ok) return
  assert.deepEqual(reading(loaded.bundle, "11")?.videoAt, [], "a reading has no video stop")
  const video = reading(loaded.bundle, "22")
  assert.deepEqual(video?.paragraphs.map((paragraph) => paragraph.text), ["A made-up video"], "a video reads only its title")
  assert.deepEqual(video?.videoAt, [1], "the video stop comes after the title")
})

// Google's page is the only source of order: the crawl manifest is its saved copy, and nothing else (capture time, page id) may decide.
async function orderSetup(t: import("node:test").TestContext, manifestOrder: string[] | null, trusted = true) {
  const { mkdtemp, rm } = await import("node:fs/promises")
  const { tmpdir } = await import("node:os")
  const path = await import("node:path")
  const { savePrivateReading, privateReadingRoot } = await import("./private-reading.ts")
  const { manifestFile, writeManifest, LISTING_VERSION } = await import("../vendors/google/reading/reading-crawl.ts")
  const base = await mkdtemp(path.join(tmpdir(), "order-provider-"))
  const before = process.env.QUIZ_PRIVATE_DIR
  process.env.QUIZ_PRIVATE_DIR = path.join(base, "private")
  t.after(async () => {
    if (before === undefined) delete process.env.QUIZ_PRIVATE_DIR
    else process.env.QUIZ_PRIVATE_DIR = before
    await rm(base, { recursive: true, force: true })
  })
  // Saved in this order, which is deliberately not any course order.
  for (const id of ["31", "12", "20", "45"]) {
    await savePrivateReading("order-test", "1", { pageId: id, title: `Made-up lesson ${id}`, text: `Made-up lesson ${id} has a sentence that is long enough to count.` })
  }
  if (manifestOrder) {
    await writeManifest(manifestFile(privateReadingRoot(), "order-test", "1"), {
      checkedAt: "2026-01-01T00:00:00.000Z",
      listing: LISTING_VERSION,
      complete: trusted,
      lessons: manifestOrder.map((id) => ({ title: `Made-up lesson ${id}`, href: `/course_templates/9/html_bundles/${id}`, pageId: id, hash: "x" })),
    })
  }
  return { ...loadExam(testRoot, "agentic-architect").courses[0]!, id: "1", examId: "order-test", provider: "private" as const }
}

test("private lessons follow the manifest order, whatever order they were saved in", async (t) => {
  const course = await orderSetup(t, ["20", "45", "12", "31"])
  const loaded = await courseBundle(course)
  assert.equal(loaded.ok, true)
  if (!loaded.ok) return
  assert.deepEqual(loaded.pages.map((page) => page.id), ["20", "45", "12", "31"])
  assert.equal(loaded.orderUnchecked, undefined)
})

test("reversing the manifest reverses the lessons, so nothing but the manifest decides", async (t) => {
  const course = await orderSetup(t, ["31", "12", "45", "20"].reverse())
  const loaded = await courseBundle(course)
  assert.equal(loaded.ok, true)
  if (!loaded.ok) return
  assert.deepEqual(loaded.pages.map((page) => page.id), ["20", "45", "12", "31"])
})

test("a saved lesson the manifest does not list is kept, after the listed ones", async (t) => {
  const course = await orderSetup(t, ["45", "20"])
  const loaded = await courseBundle(course)
  assert.equal(loaded.ok, true)
  if (!loaded.ok) return
  assert.deepEqual(loaded.pages.map((page) => page.id).slice(0, 2), ["45", "20"])
  assert.equal(loaded.pages.length, 4)
})

for (const [name, manifest] of [["no manifest", null], ["an unfinished manifest", ["20", "45", "12", "31"]]] as const) {
  test(`with ${name} the order is flagged as not checked against Google`, async (t) => {
    const course = await orderSetup(t, manifest ? [...manifest] : null, false)
    const loaded = await courseBundle(course)
    assert.equal(loaded.ok, true)
    if (!loaded.ok) return
    assert.equal(loaded.orderUnchecked, true)
    assert.equal(loaded.pages.length, 4)
  })
}

test("lesson links come only from a manifest that passed its checks", async (t) => {
  const trustedCourse = await orderSetup(t, ["20", "45", "12", "31"], true)
  const trusted = await courseBundle(trustedCourse)
  assert.equal(trusted.ok && trusted.lessonHrefs?.["20"], "/course_templates/9/html_bundles/20")
  clearCourseCache()
  const untrustedCourse = await orderSetup(t, ["20", "45", "12", "31"], false)
  const untrusted = await courseBundle(untrustedCourse)
  assert.equal(untrusted.ok, true)
  if (!untrusted.ok) return
  assert.deepEqual(untrusted.lessonHrefs ?? {}, {}, "an unfinished manifest supplies no lesson link")
})

test("a private lesson's knowledge check is left out and becomes a review stop, with the key takeaway still read", () => {
  const text = ["Made-up heading", "Teaching line.", "Knowledge check", "A made-up question?", "Option one", "Option two", "Key takeaway", "Remember this."].join("\n")
  const bundle = privateBundle([{ pageId: "9", title: "Made-up heading", text, savedAt: "2026-11-27T00:00:00.000Z" }])
  const page = reading(bundle, "9")
  assert.ok(page)
  assert.deepEqual(page.paragraphs.map((paragraph) => paragraph.text), ["Made-up heading", "Teaching line.", "Key takeaway", "Remember this."])
  assert.equal(page.review, true)
  assert.deepEqual(page.reviewAt, [2])
})

test("a private lesson with the knowledge check last keeps its button at the end", () => {
  const bundle = privateBundle([{ pageId: "9", title: "T", text: "T\nLine.\nKnowledge check\nQuestion?\nOption", savedAt: "2026-11-27T00:00:00.000Z" }])
  const page = reading(bundle, "9")
  assert.ok(page)
  assert.deepEqual(page.paragraphs.map((paragraph) => paragraph.text), ["Line."])
  assert.equal(page.review, true)
})

test("a public course of an exam whose reading file names no vendor is refused before anything is fetched", async () => {
  const { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } = await import("node:fs")
  const { tmpdir } = await import("node:os")
  const path = await import("node:path")
  const root = mkdtempSync(path.join(tmpdir(), "quiz-reading-source-"))
  const before = process.env.QUIZ_ROOT
  try {
    mkdirSync(path.join(root, "exams"))
    cpSync(path.join(testRoot, "exams/generative-ai-leader"), path.join(root, "exams/generative-ai-leader"), { recursive: true })
    const file = path.join(root, "exams/generative-ai-leader/reading.json")
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), source: "nobody" }))
    const course = loadExam(testRoot, "generative-ai-leader").courses.find((entry) => entry.format !== "rise")
    assert.ok(course)
    const asked: string[] = []
    globalThis.fetch = (async (input: string | URL | Request) => {
      asked.push(String(input))
      return new Response("[]")
    }) as typeof fetch
    process.env.QUIZ_ROOT = root
    const loaded = await courseBundle(course)
    assert.equal(loaded.ok, false)
    assert.match(loaded.ok ? "" : loaded.error, /which no vendor reads/)
    assert.deepEqual(asked, [], "nothing was fetched")
  } finally {
    if (before === undefined) delete process.env.QUIZ_ROOT
    else process.env.QUIZ_ROOT = before
    rmSync(root, { recursive: true, force: true })
  }
})

test("a private course of an exam whose reading file the vendor refuses is refused too, before its saved copy is read", async () => {
  const { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } = await import("node:fs")
  const { tmpdir } = await import("node:os")
  const path = await import("node:path")
  const root = mkdtempSync(path.join(tmpdir(), "quiz-reading-private-refused-"))
  const before = process.env.QUIZ_ROOT
  try {
    mkdirSync(path.join(root, "exams"))
    cpSync(path.join(testRoot, "exams/generative-ai-leader"), path.join(root, "exams/generative-ai-leader"), { recursive: true })
    const file = path.join(root, "exams/generative-ai-leader/reading.json")
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), source: "nobody" }))
    const course = { ...loadExam(testRoot, "generative-ai-leader").courses[0]!, provider: "private" as const }
    process.env.QUIZ_ROOT = root
    const loaded = await courseBundle(course)
    assert.equal(loaded.ok, false)
    assert.match(loaded.ok ? "" : loaded.error, /which no vendor reads/)
  } finally {
    if (before === undefined) delete process.env.QUIZ_ROOT
    else process.env.QUIZ_ROOT = before
    rmSync(root, { recursive: true, force: true })
  }
})
