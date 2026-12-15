import assert from "node:assert/strict"
import test from "node:test"
import type { Course } from "../../../lib/reading-view.ts"
import { testExam } from "../../../lib/test-exam.ts"
import { bundleUrl, coursePageUrl, readingIds, reviewUrl, riseUrl } from "./urls.ts"

// Where Google keeps a course's page, readings and bundle files, on made-up courses: the addresses follow from the course's own path and bucket.
const course: Course = {
  id: "2",
  template: "1265",
  title: "Course two",
  examId: "sample",
  provider: "google",
  bundleBase: "https://files.example/bucket",
  path: "https://courses.example/paths/7",
  folder: "T-X/2.0",
}

test("each reading links to its own page on the course site, or to the course when the counts differ", () => {
  const page = `x /course_templates/1265/html_bundles/652141 y /course_templates/1265/html_bundles/652142 /course_templates/1265/html_bundles/652141 /course_templates/1265/quizzes/652147`
  const ids = readingIds(page, course)
  assert.deepEqual(ids, ["652141", "652142"])
  assert.deepEqual(reviewUrl(course, ids, 2, 1), { url: "https://courses.example/paths/7/course_templates/1265/html_bundles/652142", direct: true })
  assert.deepEqual(reviewUrl(course, ids, 3, 1), { url: "https://courses.example/paths/7/course_templates/1265", direct: false })
})

test("a course's page is its template on the learning site", () => {
  assert.match(coursePageUrl(course), /^https:\/\/[^/]+\/course_templates\/1265$/)
})

test("a course's bundle files follow from its bucket and folder", () => {
  assert.equal(bundleUrl(course, "components"), "https://files.example/bucket/T-X/2.0/course/en/components.json")
  assert.equal(riseUrl({ ...course, folder: "T-X/v1/EN", format: "rise" }), "https://files.example/bucket/T-X/v1/EN/runtime-data.js")
})

test("bundle URLs point only at Google's public course bucket", () => {
  for (const course of testExam.courses) {
    assert.match(bundleUrl(course, "components"), /^https:\/\/storage\.googleapis\.com\/cloud-training\/cls-html5-courses\/GAIL-Chunked\/C\d_[^/]+\/course\/en\/components\.json$/)
  }
})
