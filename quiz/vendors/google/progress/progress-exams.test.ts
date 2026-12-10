import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
// These tests list the exams of a scratch repository: the machine's own private exams must not be among them.
import { emptyPrivateStore } from "../../../lib/empty-private-store.ts"
import { privateStoreRoot } from "../../../lib/exam-roots.ts"
import { pathNumber, progressExams } from "./progress-exams.ts"

test("this file lists exams against an empty private store of its own", () => {
  assert.equal(privateStoreRoot(), emptyPrivateStore)
})

const HOST = "skills.example.test"

test("the path number is read from a learning path address, and from nothing else", () => {
  assert.equal(pathNumber("https://skills.example.test/paths/111", HOST), 111)
  assert.equal(pathNumber("https://skills.example.test/paths/222/", HOST), 222)
  assert.equal(pathNumber("https://other.example.test/paths/111", HOST), null, "another host is not the Skills site")
  for (const bad of ["https://skills.example.test/focuses/5", "https://skills.example.test/paths/x", "paths/111", "", 7, null, undefined]) {
    assert.equal(pathNumber(bad, HOST), null)
  }
})

test("every exam with a learning path is listed, in id order, and the others are named as skipped", () => {
  const root = mkdtempSync(path.join(tmpdir(), "progress-exams-"))
  try {
    const exam = (folder: string, meta: unknown | null): void => {
      mkdirSync(path.join(root, "exams", folder), { recursive: true })
      if (meta !== null) writeFileSync(path.join(root, "exams", folder, "exam.json"), typeof meta === "string" ? meta : JSON.stringify(meta))
    }
    exam("beta-test", { id: "beta-test", title: "Beta exam", certification: { learningPath: "https://skills.example.test/paths/222" } })
    exam("alpha-test", { id: "alpha-test", title: "Alpha exam", certification: { learningPath: "https://skills.example.test/paths/111" } })
    exam("no-path", { id: "no-path", title: "No path" })
    exam("wrong-id", { id: "other", title: "Wrong id", certification: { learningPath: "https://skills.example.test/paths/333" } })
    exam("broken", "{ not json")
    exam("no-file", null)
    writeFileSync(path.join(root, "exams", "README.md"), "not a folder")
    assert.deepEqual(progressExams(root, HOST), {
      exams: [
        { id: "alpha-test", title: "Alpha exam", path: 111 },
        { id: "beta-test", title: "Beta exam", path: 222 },
      ],
      skipped: ["broken", "no-file", "no-path", "wrong-id"],
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("the exams the repo ships are listed with their learning paths, so a change of exam format cannot silently skip them", async () => {
  const { testRoot } = await import("../../../lib/test-exam.ts")
  const listed = progressExams(testRoot, "www.skills.google")
  assert.deepEqual(listed.skipped, [])
  assert.ok(listed.exams.length >= 3, "every shipped exam has a learning path")
})
