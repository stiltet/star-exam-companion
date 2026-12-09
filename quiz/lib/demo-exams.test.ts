import assert from "node:assert/strict"
import test from "node:test"
import { demoExams } from "./static-demo.ts"

test("the demo links the default exam at the site root and every other exam under its own name", () => {
  const exams = demoExams("generative-ai-leader=Generative AI Leader;agentic-architect=Professional Agentic Architect", "/star-exam-companion", "generative-ai-leader", "agentic-architect")
  assert.deepEqual(exams.map((exam) => [exam.id, exam.href, exam.current]), [
    ["generative-ai-leader", "/star-exam-companion/", false],
    ["agentic-architect", "/star-exam-companion/agentic-architect/", true],
  ])
  assert.equal(exams[1]?.title, "Professional Agentic Architect")
})

test("a local build, which sets no exams, lists none", () => {
  assert.deepEqual(demoExams("", "", "", ""), [])
})
