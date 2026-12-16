import assert from "node:assert/strict"
import test from "node:test"
import { coursesFrom, noReadingFrom } from "./exam-courses.ts"

// The checks on an exam's course list (exam-courses.ts), on made-up data.
const base = { path: "https://courses.example/paths/1", bundleBase: "https://files.example/sample-bucket" }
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

test("a course list that is empty, repeats an id or escapes its folder is refused", () => {
  assert.throws(() => coursesFrom({ ...base, courses: [] }, "sample"), /needs path, bundleBase and a list of courses/)
  assert.throws(() => coursesFrom({ ...base, courses: [course, course] }, "sample"), /course id 2 repeats/)
  assert.throws(() => coursesFrom({ ...base, courses: [{ ...course, folder: "../up" }] }, "sample"), /may not contain empty, \. or \.\. parts/)
})

test("courses with nothing to read aloud are listed with their reason, and may not reuse a course id", () => {
  const noReading = { id: "3", template: "30", title: "Lab", why: "It is a lab." }
  assert.deepEqual(noReadingFrom({ ...base, courses: [course], noReading: [noReading] }, "sample"), [noReading])
  assert.deepEqual(noReadingFrom({ ...base, courses: [course] }, "sample"), [])
  assert.throws(() => noReadingFrom({ ...base, courses: [course], noReading: [{ ...noReading, id: "2" }] }, "sample"), /course id 2 repeats/)
  assert.throws(() => noReadingFrom({ ...base, courses: [course], noReading: [{ ...noReading, why: "" }] }, "sample"), /needs a numeric id and template, a title and a why/)
})

test("an error names the file the author has: reading.json by default, courses.json for a format 1 folder", () => {
  assert.throws(() => coursesFrom({ ...base, courses: [] }, "sample"), /Exam sample: reading\.json needs path/)
  assert.throws(() => coursesFrom({ ...base, courses: [] }, "sample", "courses.json"), /Exam sample: courses\.json needs path/)
  assert.throws(() => coursesFrom({ ...base, courses: [{ ...course, folder: "../up" }] }, "sample"), /course folder in reading\.json may not contain/)
  const noText = { id: "3", template: "30", title: "No text", why: "A video." }
  assert.throws(() => noReadingFrom({ ...base, courses: [course], noReading: [{ ...noText, why: "" }] }, "sample"), /a noReading course in reading\.json needs/)
})

test("a null or non-object entry is named, not a bare TypeError", () => {
  assert.throws(() => coursesFrom({ ...base, courses: [null] }, "sample"), /Exam sample: every course in reading\.json must be an object/)
  assert.throws(() => noReadingFrom({ ...base, courses: [course], noReading: [null] }, "sample"), /Exam sample: every noReading course in reading\.json must be an object/)
})
