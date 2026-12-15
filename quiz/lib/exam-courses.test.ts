import assert from "node:assert/strict"
import test from "node:test"
import { coursesFrom, noReadingFrom } from "./exam-courses.ts"

// The checks on an exam's course list (exam-courses.ts), on made-up data.
const base = { path: "https://www.skills.google/paths/1", bundleBase: "https://storage.googleapis.com/sample-bucket" }
const course = { id: "2", template: "20", title: "Course two", folder: "course-two" }

test("a course list gives each course its exam, provider, bundle base and path", () => {
  assert.deepEqual(coursesFrom({ ...base, courses: [course] }, "sample"), [
    { id: "2", template: "20", title: "Course two", examId: "sample", provider: "google", bundleBase: base.bundleBase, path: base.path, folder: "course-two" },
  ])
})

test("a private course has no public folder or format, and a Google course needs a folder", () => {
  const privateCourse = { id: "4", template: "40", title: "Private", provider: "private" }
  assert.equal(coursesFrom({ ...base, courses: [privateCourse] }, "sample")[0]?.provider, "private")
  assert.throws(() => coursesFrom({ ...base, courses: [{ ...privateCourse, folder: "x" }] }, "sample"), /cannot have a public bundle folder/)
  assert.throws(() => coursesFrom({ ...base, courses: [{ id: "2", template: "20", title: "No folder" }] }, "sample"), /needs a folder/)
})

test("the messages name the courses file the exam format uses: courses.json by default, the file given otherwise", () => {
  assert.throws(() => coursesFrom({ ...base, courses: [] }, "sample"), /courses\.json needs path/)
  assert.throws(() => coursesFrom({ ...base, courses: [] }, "sample", "reading.json"), /reading\.json needs path/)
  assert.throws(() => noReadingFrom({ ...base, courses: [course], noReading: "x" }, "sample"), /noReading in courses\.json must be a list/)
  assert.throws(() => noReadingFrom({ ...base, courses: [course], noReading: "x" }, "sample", "reading.json"), /noReading in reading\.json must be a list/)
})

test("a course list that is empty, repeats an id, escapes its folder or points off the vendor's hosts is refused", () => {
  assert.throws(() => coursesFrom({ ...base, courses: [] }, "sample"), /needs path, bundleBase and a list of courses/)
  assert.throws(() => coursesFrom({ ...base, courses: [course, course] }, "sample"), /course id 2 repeats/)
  assert.throws(() => coursesFrom({ ...base, courses: [{ ...course, folder: "../up" }] }, "sample"), /may not contain empty, \. or \.\. parts/)
  assert.throws(() => coursesFrom({ ...base, bundleBase: "https://example.com/bucket", courses: [course] }, "sample"), /bundleBase must be on/)
})

test("courses with nothing to read aloud are listed with their reason, and may not reuse a course id", () => {
  const noReading = { id: "3", template: "30", title: "Lab", why: "It is a lab." }
  assert.deepEqual(noReadingFrom({ ...base, courses: [course], noReading: [noReading] }, "sample"), [noReading])
  assert.deepEqual(noReadingFrom({ ...base, courses: [course] }, "sample"), [])
  assert.throws(() => noReadingFrom({ ...base, courses: [course], noReading: [{ ...noReading, id: "2" }] }, "sample"), /course id 2 repeats/)
  assert.throws(() => noReadingFrom({ ...base, courses: [course], noReading: [{ ...noReading, why: "" }] }, "sample"), /needs a numeric id and template, a title and a why/)
})
