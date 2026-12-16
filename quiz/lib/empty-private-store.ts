import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

// A test that reads the exams of a repository must not also read the private exams of the machine it runs on: the owner's store would change
// what the same test finds on another machine. Whoever imports this file gets an empty private store of its own, removed when the process ends,
// until the test points QUIZ_PRIVATE_DIR somewhere else. (A static import runs before the test body, so a test's own setting wins.)
export const emptyPrivateStore = mkdtempSync(path.join(tmpdir(), "quiz-no-private-"))
process.env.QUIZ_PRIVATE_DIR = emptyPrivateStore
process.on("exit", () => rmSync(emptyPrivateStore, { recursive: true, force: true }))
