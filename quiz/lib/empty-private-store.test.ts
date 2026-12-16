import assert from "node:assert/strict"
import { readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { privateStoreRoot } from "./exam-roots.ts"
import { emptyPrivateStore } from "./empty-private-store.ts"
import "./test-exam.ts"

test("a test that imports the helper reads an empty private store of its own, never the machine's", () => {
  assert.equal(privateStoreRoot(), emptyPrivateStore, "the store the code reads is the scratch one")
  assert.equal(path.dirname(emptyPrivateStore), path.resolve(tmpdir()), "it is a scratch folder")
  assert.deepEqual(readdirSync(emptyPrivateStore), [], "it holds nothing")
  assert.notEqual(privateStoreRoot(), path.join(process.env.HOME ?? "", "Library", "Application Support", "star-exam-companion", "private-reading"))
})
