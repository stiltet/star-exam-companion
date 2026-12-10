import childProcess from "node:child_process"
import { syncBuiltinESMExports } from "node:module"

// The browser tests' preload: it blocks speech generation, and installs the vendor's synthetic course text, which keeps the tests
// independent of the vendor's availability and copyright. It answers for every exam's courses, since the exam can be switched while
// the tests run.
import "../vendors/google/e2e/google-fetch-fixture.mjs"

const originalSpawn = childProcess.spawn
childProcess.spawn = function (command, ...args) {
  if (command === "say" || command === "afconvert") throw new Error(`Browser tests must not run ${command}`)
  return originalSpawn.call(this, command, ...args)
}
syncBuiltinESMExports()
