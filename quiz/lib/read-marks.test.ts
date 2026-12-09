import assert from "node:assert/strict"
import test, { type TestContext } from "node:test"
import { appendFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import type { ScoreLine } from "./learn.ts"
import type { Reading } from "./reading-view.ts"
import { pagesRead, readAnswer, readAt, readLabel } from "./read-marks.ts"
import { isVideoOnly, planVideoMarks, toCourseReading, videoPagesToMark } from "../vendors/google/progress/read-marks-plan.ts"
import { saveVideoMarks } from "../vendors/google/progress/read-marks-save.ts"

const reading = (over: Partial<Reading>): Reading => ({ title: "T", paragraphs: [{ text: "T", heading: true }], review: false, reviewAt: [], videoAt: [1], ...over })

test("a video-only page has only headings, a video and no review", () => {
  assert.equal(isVideoOnly(reading({}), "T"), true)
  // A private copy keeps the title as a plain paragraph, not a heading.
  assert.equal(isVideoOnly(reading({ paragraphs: [{ text: " the  title ", heading: false }] }), "The title"), true)
  assert.equal(isVideoOnly(reading({ paragraphs: [{ text: "T", heading: true }, { text: "Some text.", heading: false }] }), "T"), false)
  assert.equal(isVideoOnly(reading({ paragraphs: [{ text: "Other words.", heading: false }] }), "T"), false)
  assert.equal(isVideoOnly(reading({ review: true }), "T"), false)
  assert.equal(isVideoOnly(reading({ videoAt: [] }), "T"), false)
  assert.equal(isVideoOnly(null, "T"), false)
})

test("only a video-only page whose same-titled unit is done, and that is not read yet, is marked", () => {
  const pages = [
    { id: "1", title: "Intro video", videoOnly: true },
    { id: "2", title: "A reading", videoOnly: false },
    { id: "3", title: "Second  VIDEO", videoOnly: true },
    { id: "4", title: "Not done video", videoOnly: true },
    { id: "5", title: "Read already", videoOnly: true },
    { id: "6", title: "No unit video", videoOnly: true },
  ]
  const units = [
    { name: "intro video", done: true },
    { name: "A reading", done: true },
    { name: "Second video", done: true },
    { name: "Not done video", done: false },
    { name: "Read already", done: true },
    { name: "Unit without a page", done: true },
  ]
  assert.deepEqual(videoPagesToMark(pages, units, new Set(["5"])), ["1", "3"])
  assert.deepEqual(videoPagesToMark(pages, [], new Set()), [])
})

const line = (asked: string, date: string, at?: string): ScoreLine => ({ date, session: 1, mode: "reading", asked: [asked], missed: [], ...(at === undefined ? {} : { at }) })

test("pages read and the answer saved for one", () => {
  const lines = [line("2/9", "2026-12-02"), line("2/10", "2026-12-02"), { ...line("3/1", "2026-12-02"), mode: "practice" }]
  assert.deepEqual([...pagesRead(lines, "2")].sort(), ["10", "9"])
  assert.equal(pagesRead(lines, "3").size, 0)
  assert.deepEqual(readAnswer("2", "9", new Date("2026-12-03T12:00:00.000Z"), "abc"), { id: "abc", at: "2026-12-03T12:00:00.000Z", mode: "reading", asked: ["2/9"], missed: [] })
})

test("the latest saved line for a page says when it was read", () => {
  const lines = [line("2/9", "2026-12-01", "2026-12-01T08:00:00.000Z"), line("2/9", "2026-12-02", "2026-12-02T21:21:00.000Z"), line("2/8", "2026-12-03", "2026-12-03T09:00:00.000Z")]
  assert.deepEqual(readAt(lines, "2/9"), { date: "2026-12-02", at: "2026-12-02T21:21:00.000Z" })
  assert.equal(readAt(lines, "2/7"), null)
  assert.deepEqual(readAt([line("2/9", "2025-11-05")], "2/9"), { date: "2025-11-05" })
})

test("the label says today, yesterday or the date, with the time in the given zone", () => {
  const now = new Date("2026-12-03T12:00:00.000Z")
  const at = (iso: string) => ({ date: iso.slice(0, 10), at: iso })
  assert.equal(readLabel(at("2026-12-03T05:05:00.000Z"), now, "Europe/Stockholm"), "READ TODAY AT 06:05")
  assert.equal(readLabel(at("2026-12-02T21:21:00.000Z"), now, "Europe/Stockholm"), "READ YESTERDAY AT 22:21")
  assert.equal(readLabel(at("2026-12-01T21:21:00.000Z"), now, "Europe/Stockholm"), "READ 1 DEC AT 22:21")
  assert.equal(readLabel(at("2025-12-01T21:21:00.000Z"), now, "Europe/Stockholm"), "READ 1 DEC 2025 AT 22:21")
  // The same moment is another day in another zone: 23:30 UTC on the 2nd is already the 3rd in Stockholm.
  assert.equal(readLabel(at("2026-12-02T23:30:00.000Z"), now, "Europe/Stockholm"), "READ TODAY AT 00:30")
  assert.equal(readLabel(at("2026-12-02T23:30:00.000Z"), now, "UTC"), "READ YESTERDAY AT 23:30")
  // A day the clocks change is still one day back.
  assert.equal(readLabel(at("2026-03-28T22:00:00.000Z"), new Date("2026-03-29T10:00:00.000Z"), "Europe/Stockholm"), "READ YESTERDAY AT 23:00")
  // A line saved before lines carried their moment says the day only.
  assert.equal(readLabel({ date: "2025-11-05" }, now, "Europe/Stockholm"), "READ 5 NOV")
})

const examCourses = [{ id: "1", title: "One", template: "11" }, { id: "2", title: "Two", template: "22" }, { id: "3", title: "Three", template: "33" }]
const videoReading = reading({})
const textReading = reading({ paragraphs: [{ text: "T", heading: true }, { text: "Words.", heading: false }] })

test("the plan covers the exam's courses that were fetched; a course with no reading, or one that fails, marks nothing and says why", async () => {
  const plan = await planVideoMarks({
    examCourses,
    fetched: [
      { template: 11, units: [{ name: "Watch", done: true }, { name: "Words", done: true }] },
      { template: 22, units: [{ name: "Watch", done: true }] },
      { template: 99, units: [{ name: "Watch", done: true }] },
    ],
    load: async (course) => {
      if (course.id === "2") return { ok: false, error: "x" }
      if (course.id === "3") throw new Error("boom\nmore")
      return { ok: true, pages: [{ id: "a", title: "Watch" }, { id: "b", title: "Words" }, { id: "c", title: "Already" }], page: (id) => (id === "b" ? textReading : videoReading) }
    },
    lines: [line("1/c", "2026-12-02")],
  })
  // Course 3 is in the exam but was not fetched; template 99 is fetched but not in the exam: neither appears.
  assert.deepEqual(plan, [
    { course: "1", title: "One", marked: ["a"] },
    { course: "2", title: "Two", marked: [], note: "reading text could not be loaded (x), so nothing to mark" },
  ])
  const failing = await planVideoMarks({ examCourses, fetched: [{ template: 33, units: [] }], load: async () => { throw new Error("boom\nmore") }, lines: [] })
  assert.deepEqual(failing, [{ course: "3", title: "Three", marked: [], note: "could not be read (boom)" }])
})

test("a repeated title is paired by position; when the counts differ nothing of that title is marked, and the plan says how many were left", async () => {
  const twice = [{ id: "1", title: "Overview", videoOnly: true }, { id: "2", title: "overview ", videoOnly: true }, { id: "3", title: "Single", videoOnly: true }]
  // The n-th page of a title is the n-th unit of that title: only the second unit is done, so only the second page is marked.
  assert.deepEqual(videoPagesToMark(twice, [{ name: "Overview", done: false }, { name: "Overview", done: true }, { name: "Single", done: true }], new Set()), ["2", "3"])
  assert.deepEqual(videoPagesToMark(twice, [{ name: "Overview", done: true }, { name: "Overview", done: true }, { name: "Single", done: true }], new Set()), ["1", "2", "3"])
  assert.deepEqual(videoPagesToMark(twice, [{ name: "Overview", done: true }, { name: "Overview", done: false }], new Set()), ["1"])
  // A text page counts in the position, and a page already read keeps its place: the second page is still the second unit.
  const mixed = [{ id: "1", title: "Overview", videoOnly: false }, { id: "2", title: "Overview", videoOnly: true }]
  assert.deepEqual(videoPagesToMark(mixed, [{ name: "Overview", done: true }, { name: "Overview", done: false }], new Set()), [])
  assert.deepEqual(videoPagesToMark(mixed, [{ name: "Overview", done: false }, { name: "Overview", done: true }], new Set()), ["2"])
  // A page already read keeps its place in the pairing: the second page is still the second unit.
  const readFirst = [{ id: "1", title: "Overview", videoOnly: true }, { id: "2", title: "Overview", videoOnly: true }]
  assert.deepEqual(videoPagesToMark(readFirst, [{ name: "Overview", done: false }, { name: "Overview", done: true }], new Set(["1"])), ["2"])
  assert.deepEqual(videoPagesToMark(readFirst, [{ name: "Overview", done: true }, { name: "Overview", done: false }], new Set(["1"])), [])
  // Two pages but one unit, or one page but two units: the position means nothing, so none is marked.
  assert.deepEqual(videoPagesToMark(twice, [{ name: "Overview", done: true }, { name: "Single", done: true }], new Set()), ["3"])
  assert.deepEqual(videoPagesToMark(twice.slice(2), [{ name: "Single", done: true }, { name: "single", done: false }], new Set()), [])
  const plan = await planVideoMarks({
    examCourses,
    fetched: [{ template: 11, units: [{ name: "Overview", done: true }, { name: "Single", done: true }] }],
    load: async () => ({ ok: true, pages: twice.map(({ id, title }) => ({ id, title })), page: () => videoReading }),
    lines: [],
  })
  assert.deepEqual(plan, [{ course: "1", title: "One", marked: ["3"], note: "2 video pages left unmarked: their title is repeated and the order cannot be trusted, or appears a different number of times as pages and as units" }])
})

test("the courses load side by side, ten at a time at most, and the plan keeps the exam's order", async () => {
  const many = Array.from({ length: 12 }, (_, index) => ({ id: String(index + 1), title: `Course ${index + 1}`, template: String(100 + index) }))
  let running = 0
  let most = 0
  const plan = await planVideoMarks({
    examCourses: many,
    fetched: many.map((course) => ({ template: Number(course.template), units: [] })),
    load: async (course) => {
      running += 1
      most = Math.max(most, running)
      // The first course is the slowest, so a plan that kept the order of arrival would put it last.
      await new Promise((resolve) => setTimeout(resolve, course.id === "1" ? 30 : 5))
      running -= 1
      return { ok: true, pages: [], page: () => null }
    },
    lines: [],
  })
  assert.equal(most, 10, "ten loads ran together, never more")
  assert.deepEqual(plan.map((entry) => entry.course), many.map((course) => course.id))
})

// A scores file in a folder of its own, removed when the test ends.
const scratch = (t: TestContext): string => {
  const folder = mkdtempSync(path.join(tmpdir(), "read-marks-"))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  return path.join(folder, "scores-made-up.jsonl")
}
const marked = (...pairs: [string, string[]][]) => pairs.map(([course, pages]) => ({ course, title: `Course ${course}`, marked: pages }))
const savedLines = (file: string) => readFileSync(file, "utf8").trim().split("\n").map((text) => JSON.parse(text) as ScoreLine & { id: string; at: string })

test("saving the marks writes one reading line per page with the run's moment, and nothing for a page already read", (t) => {
  const file = scratch(t)
  const now = new Date("2026-12-03T13:00:00.000Z")
  let n = 0
  const newId = () => `id-${(n += 1)}`
  assert.equal(saveVideoMarks(file, marked(["2", ["9", "10"]], ["3", ["1"]]), now, newId), 3)
  const first = savedLines(file)
  assert.deepEqual(first.map((entry) => [entry.mode, entry.asked, entry.at, entry.missed]), [
    ["reading", ["2/9"], now.toISOString(), []],
    ["reading", ["2/10"], now.toISOString(), []],
    ["reading", ["3/1"], now.toISOString(), []],
  ])
  assert.ok(first.every((entry) => entry.date === "2026-12-03" && typeof entry.session === "number"))
  // A second run, or a page that was read by hand meanwhile, adds nothing and keeps the first time.
  assert.equal(saveVideoMarks(file, marked(["2", ["9", "10"]], ["3", ["1"]]), new Date("2026-12-04T09:00:00.000Z"), newId), 0)
  assert.equal(savedLines(file).length, 3)
  assert.deepEqual(readAt(savedLines(file), "2/9"), { date: "2026-12-03", at: now.toISOString() })
})

test("a page the quiz saved as read while the courses were loading is not stamped again", (t) => {
  const file = scratch(t)
  writeFileSync(file, "")
  const planned = marked(["2", ["9", "10"]])
  // The quiz saves page 9 after the plan was made and before the fetch appends.
  appendFileSync(file, `${JSON.stringify({ ...line("2/9", "2026-12-03", "2026-12-03T12:30:00.000Z"), id: "by-hand" })}\n`)
  assert.equal(saveVideoMarks(file, planned, new Date("2026-12-03T13:00:00.000Z"), () => "fetched"), 1)
  const lines = savedLines(file)
  assert.deepEqual(lines.map((entry) => [entry.asked[0], entry.at]), [["2/9", "2026-12-03T12:30:00.000Z"], ["2/10", "2026-12-03T13:00:00.000Z"]])
})

test("the plan and the save together mark exactly the video-only page whose unit is done, once", async (t) => {
  const file = scratch(t)
  writeFileSync(file, "")
  const pages = [{ id: "a", title: "Watch" }, { id: "b", title: "Words" }, { id: "c", title: "Already" }, { id: "d", title: "Not done" }]
  const run = async (now: string) => {
    const plan = await planVideoMarks({
      examCourses,
      fetched: [{ template: 11, units: [{ name: "Watch", done: true }, { name: "Words", done: true }, { name: "Already", done: true }, { name: "Not done", done: false }] }],
      load: async () => ({ ok: true, pages, page: (id) => (id === "b" ? textReading : videoReading) }),
      // What the file holds when the plan is made (page c was read by hand yesterday).
      lines: savedLines(file),
    })
    return saveVideoMarks(file, plan, new Date(now), () => crypto.randomUUID())
  }
  appendFileSync(file, `${JSON.stringify({ ...line("1/c", "2026-12-02", "2026-12-02T20:00:00.000Z"), id: "by-hand" })}\n`)
  assert.equal(await run("2026-12-03T13:00:00.000Z"), 1)
  assert.deepEqual(savedLines(file).map((entry) => [entry.asked[0], entry.at]), [["1/c", "2026-12-02T20:00:00.000Z"], ["1/a", "2026-12-03T13:00:00.000Z"]])
  // A second run finds nothing left to mark.
  assert.equal(await run("2026-12-04T09:00:00.000Z"), 0)
  assert.equal(savedLines(file).length, 2)
})

test("a scores file the save creates is private to its owner", (t) => {
  const file = scratch(t)
  assert.equal(saveVideoMarks(file, marked(["2", ["9"]]), new Date("2026-12-03T13:00:00.000Z"), () => "id-1"), 1)
  assert.equal(statSync(file).mode & 0o777, 0o600)
})

test("a repeated title is never paired when the page order is not proven, a unique title still is", () => {
  const pages = [{ id: "1", title: "Overview", videoOnly: true }, { id: "2", title: "Overview", videoOnly: true }, { id: "3", title: "Single", videoOnly: true }]
  const units = [{ name: "Overview", done: true }, { name: "Overview", done: true }, { name: "Single", done: true }]
  assert.deepEqual(videoPagesToMark(pages, units, new Set(), true), ["1", "2", "3"])
  assert.deepEqual(videoPagesToMark(pages, units, new Set(), false), ["3"])
})

test("a quiz or a lab is never the unit of a reading page, and an empty title pairs with nothing", async () => {
  const pages = [{ id: "1", title: "Overview", videoOnly: true }, { id: "2", title: "Overview", videoOnly: false }, { id: "3", title: "", videoOnly: true }]
  const units = [{ name: "Overview", kind: "quiz", done: true }, { name: "Overview", kind: "lab", done: true }, { name: "Overview", kind: "video", done: false }, { name: "", kind: "video", done: true }]
  const plan = await planVideoMarks({
    examCourses,
    fetched: [{ template: 11, units }],
    load: async () => ({ ok: true, pages: pages.map(({ id, title }) => ({ id, title })), page: (id) => (id === "2" ? textReading : videoReading) }),
    lines: [],
  })
  // A quiz or a lab is not a unit of the page, so "Overview" is one page-pair of two pages and one unit: left alone, not marked from the quiz.
  assert.deepEqual(plan.map((entry) => entry.marked), [[]])
  // An unchecked order reaches the plan from the loader.
  const unchecked = await planVideoMarks({
    examCourses,
    fetched: [{ template: 11, units: [{ name: "Overview", kind: "video", done: true }, { name: "Overview", kind: "video", done: true }] }],
    load: async () => ({ ok: true, orderUnchecked: true, pages: [{ id: "1", title: "Overview" }, { id: "2", title: "Overview" }], page: () => videoReading }),
    lines: [],
  })
  assert.deepEqual(unchecked, [{ course: "1", title: "One", marked: [], note: "2 video pages left unmarked: their title is repeated and the order cannot be trusted, or appears a different number of times as pages and as units" }])
})

test("the loader's page order flag reaches the planner, proven or not", () => {
  const unproven = toCourseReading({ ok: true, pages: [], orderUnchecked: true }, () => null)
  assert.ok(unproven.ok && unproven.orderUnchecked === true, "an unproven order is passed on")
  const proven = toCourseReading({ ok: true, pages: [] }, () => null)
  assert.ok(proven.ok && proven.orderUnchecked === false, "a proven order is passed on as proven")
})

test("the loader's pages and the reading of a page reach the planner, and a failure keeps its reason", () => {
  const asked: string[] = []
  const sentinel = reading({ title: "Sentinel" })
  const pages = [{ id: "x", title: "Sentinel" }]
  const ok = toCourseReading({ ok: true, pages }, (id) => { asked.push(id); return sentinel })
  assert.ok(ok.ok)
  assert.equal(ok.pages, pages)
  assert.equal(ok.page("x"), sentinel, "the planner reads the page through the loader's own reading")
  assert.deepEqual(asked, ["x"], "and asks for the page it was given")
  assert.deepEqual(toCourseReading({ ok: false, error: "no" }, () => null), { ok: false, error: "no" })
})

test("a quiz or a lab with a page's own title is not its unit, so the page is not marked from it", async () => {
  for (const kind of ["quiz", "lab"]) {
    const plan = await planVideoMarks({
      examCourses,
      fetched: [{ template: 11, units: [{ name: "Overview", kind, done: true }] }],
      load: async () => ({ ok: true, pages: [{ id: "1", title: "Overview" }], page: () => videoReading }),
      lines: [],
    })
    assert.deepEqual(plan, [{ course: "1", title: "One", marked: [] }], `a done ${kind} is not the unit of a video page`)
  }
  // The same page and a done video unit of that title is marked, so the test above is about the kind and nothing else.
  const marked = await planVideoMarks({
    examCourses,
    fetched: [{ template: 11, units: [{ name: "Overview", kind: "video", done: true }] }],
    load: async () => ({ ok: true, pages: [{ id: "1", title: "Overview" }], page: () => videoReading }),
    lines: [],
  })
  assert.deepEqual(marked, [{ course: "1", title: "One", marked: ["1"] }])
})
