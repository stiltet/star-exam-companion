import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { testRoot } from "../../../lib/test-exam.ts"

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

test("progress-login deletes the saved session before it opens a window, and says so when Chrome cannot start, with no false success", () => {
  const base = mkdtempSync(path.join(tmpdir(), "progress-login-"))
  try {
    const profile = path.join(base, "profile")
    mkdirSync(path.join(profile, "Default", "Sessions"), { recursive: true })
    writeFileSync(path.join(profile, "Default", "Sessions", "Session_1"), "a saved lesson tab")
    mkdirSync(path.join(base, "no-browsers"))
    const run = spawnSync(process.execPath, ["scripts/progress-login.mts"], {
      cwd: path.join(testRoot, "quiz"),
      env: { ...process.env, NO_COLOR: "1", PROGRESS_PROFILE_DIR: profile, READING_PROFILE_DIR: path.join(base, "crawl"), PROGRESS_CDP_PORT: "40335", PLAYWRIGHT_BROWSERS_PATH: path.join(base, "no-browsers") },
      encoding: "utf8",
      timeout: 30_000,
    })
    assert.equal(run.status, 1)
    assert.match(run.stderr, /Could not start Chrome for Testing/)
    assert.ok(!run.stdout.includes("Window closed"))
    assert.equal(existsSync(path.join(profile, "Default", "Sessions")), false, "the saved session is deleted before Chrome starts")
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

import type { ChildProcess } from "node:child_process"
let chromeStandIn: ChildProcess | null = null

test("progress-login stops, and says so, when Chrome already holds the progress profile, instead of printing a false success", () => {
  const base = mkdtempSync(path.join(tmpdir(), "progress-login-"))
  try {
    const profile = path.join(base, "profile")
    mkdirSync(profile)
    // The lock names a live process whose command line says chrome, as a running Chrome's lock names that Chrome.
    const standIn = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)", "chrome-stand-in"], { stdio: "ignore" })
    chromeStandIn = standIn
    symlinkSync(`example-host-${standIn.pid}`, path.join(profile, "SingletonLock"))
    const run = spawnSync(process.execPath, ["scripts/progress-login.mts"], {
      cwd: path.join(testRoot, "quiz"),
      env: { ...process.env, NO_COLOR: "1", PROGRESS_PROFILE_DIR: profile, READING_PROFILE_DIR: path.join(base, "crawl"), PROGRESS_CDP_PORT: "40334" },
      encoding: "utf8",
      timeout: 30_000,
    })
    assert.equal(run.status, 1)
    assert.match(run.stderr, /Chrome already holds the progress profile/)
    assert.ok(!run.stdout.includes("Window closed"))
  } finally {
    chromeStandIn?.kill()
    rmSync(base, { recursive: true, force: true })
  }
})
