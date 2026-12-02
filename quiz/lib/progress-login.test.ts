import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { testRoot } from "./test-pack.ts"

// progress-login opens a window, so a test only runs its refusal, which happens before any browser starts.

test("progress-login refuses the crawl's profile folder and opens no window", () => {
  const base = mkdtempSync(path.join(tmpdir(), "progress-login-"))
  try {
    const shared = path.join(base, "profile")
    const run = spawnSync(process.execPath, ["scripts/progress-login.mts"], {
      cwd: path.join(testRoot, "quiz"),
      env: { ...process.env, NO_COLOR: "1", PROGRESS_PROFILE_DIR: shared, READING_PROFILE_DIR: shared, PROGRESS_CDP_PORT: "40333" },
      encoding: "utf8",
      timeout: 30_000,
    })
    assert.equal(run.status, 1)
    assert.match(run.stderr, /crawl's profile folder/)
    assert.ok(!run.stdout.includes("Opening Chrome"))
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})
