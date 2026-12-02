import assert from "node:assert/strict"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { clearRestorableSession, ensurePrivateFolder, profileInUse } from "./progress-session.ts"

function profile(lockPid: number | null): { dir: string; sessions: string; cookies: string } {
  const dir = mkdtempSync(path.join(tmpdir(), "progress-session-"))
  const sessions = path.join(dir, "Default", "Sessions")
  mkdirSync(sessions, { recursive: true })
  writeFileSync(path.join(sessions, "Tabs_1"), "restorable tabs")
  writeFileSync(path.join(dir, "Default", "Current Session"), "old name")
  const cookies = path.join(dir, "Default", "Cookies")
  writeFileSync(cookies, "the sign-in")
  if (lockPid !== null) symlinkSync(`example-host-${lockPid}`, path.join(dir, "SingletonLock"))
  return { dir, sessions, cookies }
}

test("the saved session is deleted before a start, and the sign-in and settings are kept", () => {
  const { dir, sessions, cookies } = profile(null)
  try {
    assert.deepEqual(clearRestorableSession(dir), { ok: true })
    assert.equal(existsSync(sessions), false)
    assert.equal(existsSync(path.join(dir, "Default", "Current Session")), false)
    assert.equal(existsSync(cookies), true)
    assert.deepEqual(clearRestorableSession(dir), { ok: true }, "a profile with no session is fine")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("a profile held by a running Chrome is left alone and reported, a lock from a dead Chrome is not", () => {
  const live = profile(process.pid)
  const dead = profile(2_000_000_000)
  try {
    assert.equal(profileInUse(live.dir), true)
    const refused = clearRestorableSession(live.dir)
    assert.equal(refused.ok, false)
    assert.match(refused.ok ? "" : refused.reason, /progress:login window/)
    assert.equal(existsSync(live.sessions), true, "nothing is deleted under a running Chrome")
    assert.equal(profileInUse(dead.dir), false)
    assert.deepEqual(clearRestorableSession(dead.dir), { ok: true })
    assert.equal(existsSync(dead.sessions), false)
  } finally {
    rmSync(live.dir, { recursive: true, force: true })
    rmSync(dead.dir, { recursive: true, force: true })
  }
})

test("a folder for the real account's data is made private, new or already there", () => {
  const base = mkdtempSync(path.join(tmpdir(), "progress-private-"))
  try {
    const fresh = path.join(base, "a", "b")
    ensurePrivateFolder(fresh)
    assert.equal(statSync(fresh).mode & 0o077, 0)
    const loose = path.join(base, "loose")
    mkdirSync(loose, { mode: 0o755 })
    chmodSync(loose, 0o755)
    ensurePrivateFolder(loose)
    assert.equal(statSync(loose).mode & 0o077, 0)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})
