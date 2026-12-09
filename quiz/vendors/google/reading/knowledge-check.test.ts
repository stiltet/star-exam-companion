import assert from "node:assert/strict"
import test from "node:test"
import { knowledgeCheckLink } from "./knowledge-check.ts"

test("a lesson with a saved address opens that lesson and says it does the knowledge check", () => {
  assert.deepEqual(knowledgeCheckLink("https://example.test", "/course_templates/9/html_bundles/20", "https://example.test/course_templates/9"), {
    url: "https://example.test/course_templates/9/html_bundles/20",
    direct: true,
    label: "DO THE KNOWLEDGE CHECK",
  })
})

test("a lesson with no saved address opens the course page and the button says so, with no lesson label", () => {
  const link = knowledgeCheckLink("https://example.test", undefined, "https://example.test/course_templates/9")
  assert.equal(link.url, "https://example.test/course_templates/9")
  assert.equal(link.direct, false)
  assert.equal(link.label, undefined, "the button's own wording for a course-page link is used")
})
