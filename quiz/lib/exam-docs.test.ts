import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import { examJsonSchema } from "./exam-schema.ts"

// docs/exams.md is the guide an exam author follows, so its exam.json row has to name every key the schema accepts and say what each
// optional one is for. A key that is missing, or that says only "(optional)", is a key the author leaves out.
const guide = readFileSync(path.join(import.meta.dirname, "..", "..", "docs", "exams.md"), "utf8")
const row = guide.split("\n").find((line) => line.startsWith("| `exam.json` |"))

test("the exam guide has a row for exam.json", () => {
  assert.ok(row, "docs/exams.md has no exam.json row")
})

test("the exam guide's exam.json row names every key the schema accepts", () => {
  const missing = Object.keys(examJsonSchema.shape).filter((key) => !row?.includes(`\`${key}\``))
  assert.deepEqual(missing, [])
})

test("the exam guide says what each optional exam.json key is for", () => {
  const bare = [...(row ?? "").matchAll(/`(\w+)` \(optional\)/g)].map((match) => match[1])
  assert.deepEqual(bare, [])
})
