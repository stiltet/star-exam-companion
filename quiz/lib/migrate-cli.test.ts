import assert from "node:assert/strict"
import test from "node:test"
import { migrateReport, parseMigrateArgs } from "./migrate-cli.ts"

test("exam:migrate reads a licence given with an equals sign, and the exam ids it applies to", () => {
  assert.deepEqual(parseMigrateArgs(["one", "two", "--licence=CC BY 4.0"]), { licence: "CC BY 4.0", exams: ["one", "two"] })
  assert.deepEqual(parseMigrateArgs(["one", "--licence=Own work"]), { licence: "Own work", exams: ["one"] })
  assert.deepEqual(parseMigrateArgs([]), { licence: undefined, exams: [] }, "no licence: every format 1 exam may be upgraded")
  assert.deepEqual(parseMigrateArgs(["one"]), { licence: undefined, exams: ["one"] })
})

test("exam:migrate refuses a licence with no text, a licence given with a space, a licence for no exam and a flag it does not have", () => {
  assert.throws(() => parseMigrateArgs(["one", "--licence="]), /--licence needs the licence text/)
  assert.throws(() => parseMigrateArgs(["one", "--licence=--other"]), /--licence needs the licence text/)
  assert.throws(() => parseMigrateArgs(["--licence", "maths"]), /after an equals sign/, "the space form would take an exam id for the licence")
  assert.throws(() => parseMigrateArgs(["--licence=MIT"]), /needs the ids of the exams it applies to/, "one licence is never stamped on every exam")
  assert.throws(() => parseMigrateArgs(["one", "--licence=MIT", "--licence=GPL"]), /--licence is given once/, "the last one never silently wins")
  assert.throws(() => parseMigrateArgs(["--licenc=MIT", "one"]), /--licenc=MIT is not an option of exam:migrate/)
})

test("exam:migrate refuses a word after the licence, so a licence that was not quoted never turns its words into exam ids", () => {
  // `pnpm exam:migrate one --licence=Own work two` reaches the program as these four words, whether or not "work" and "two" are exams that exist.
  assert.throws(() => parseMigrateArgs(["one", "--licence=Own", "work", "two"]), /"work" follows --licence/)
  assert.throws(() => parseMigrateArgs(["--licence=Own", "work", "one"]), /"work" follows --licence.*last/, "the licence first form is gone: it cannot tell a word of the licence from an exam")
  assert.throws(() => parseMigrateArgs(["one", "--licence=Own", "two"]), /"two" follows --licence/, "even the id of an exam that exists is refused after the licence")
  assert.deepEqual(parseMigrateArgs(["one", "work", "--licence=Own work"]), { licence: "Own work", exams: ["one", "work"] }, "quoted, the licence may contain any word, an exam id included")
})

test("exam:migrate prints the licence hint only for an exam upgraded now without a licence, and only advice that still works", () => {
  assert.deepEqual(migrateReport([], undefined), ["No exam is in format 1."])
  assert.deepEqual(migrateReport([{ id: "one", migrated: false }], undefined), ["one: already format 2"], "nothing was upgraded, so there is nothing to say about a licence")
  const upgraded = migrateReport([{ id: "one", migrated: true }, { id: "two", migrated: false }], undefined)
  assert.equal(upgraded[0], "one: upgraded to format 2")
  assert.equal(upgraded[1], "two: already format 2")
  assert.match(upgraded[2] ?? "", /sources\.json[\s\S]*pnpm exam:move <exam> --private/)
  assert.doesNotMatch(upgraded[2] ?? "", /--licence/, "an upgraded exam is in format 2, which --licence no longer reaches")
  assert.deepEqual(migrateReport([{ id: "one", migrated: true }], "CC BY 4.0"), ["one: upgraded to format 2"], "a licence was written, so no hint")
})
