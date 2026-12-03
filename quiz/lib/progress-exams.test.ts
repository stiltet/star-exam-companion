import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { pathNumber, progressExams } from "./progress-exams.ts"

const HOST = "skills.example.test"

test("the path number is read from a learning path address, and from nothing else", () => {
  assert.equal(pathNumber("https://skills.example.test/paths/111", HOST), 111)
  assert.equal(pathNumber("https://skills.example.test/paths/222/", HOST), 222)
  assert.equal(pathNumber("https://other.example.test/paths/111", HOST), null, "another host is not the Skills site")
  for (const bad of ["https://skills.example.test/focuses/5", "https://skills.example.test/paths/x", "paths/111", "", 7, null, undefined]) {
    assert.equal(pathNumber(bad, HOST), null)
  }
})

test("every pack with a learning path is listed, in id order, and the others are named as skipped", () => {
  const root = mkdtempSync(path.join(tmpdir(), "progress-exams-"))
  try {
    const pack = (folder: string, meta: unknown | null): void => {
      mkdirSync(path.join(root, "exams", folder), { recursive: true })
      if (meta !== null) writeFileSync(path.join(root, "exams", folder, "pack.json"), typeof meta === "string" ? meta : JSON.stringify(meta))
    }
    pack("beta-test", { id: "beta-test", title: "Beta exam", learningPath: "https://skills.example.test/paths/222" })
    pack("alpha-test", { id: "alpha-test", title: "Alpha exam", learningPath: "https://skills.example.test/paths/111" })
    pack("no-path", { id: "no-path", title: "No path" })
    pack("wrong-id", { id: "other", title: "Wrong id", learningPath: "https://skills.example.test/paths/333" })
    pack("broken", "{ not json")
    pack("no-file", null)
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
