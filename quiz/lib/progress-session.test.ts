import assert from "node:assert/strict"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { spawn } from "node:child_process"
import { createServer as createNetServer, type AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { acquireRunLock, clearRestorableSession, ensurePrivateFolder, lockHolderPid, pidLooksLikeChrome, portListenerPids, profileInUse } from "./progress-session.ts"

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

// A process whose command line says chrome, standing in for a running Chrome (the lock names its pid).
function standInChrome(): { pid: number; stop: () => void } {
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)", "chrome-stand-in"], { stdio: "ignore" })
  return { pid: child.pid as number, stop: () => { child.kill() } }
}

test("a profile held by a running Chrome is left alone and reported, a lock from a dead Chrome is not", () => {
  const chrome = standInChrome()
  const live = profile(chrome.pid)
  const dead = profile(2_000_000_000)
  try {
    assert.equal(profileInUse(live.dir), true)
    const refused = clearRestorableSession(live.dir)
    assert.equal(refused.ok, false)
    assert.match(refused.ok ? "" : refused.reason, /progress:login window/)
    assert.match(refused.ok ? "" : refused.reason, /pkill -f progress-profile/)
    assert.equal(existsSync(live.sessions), true, "nothing is deleted under a running Chrome")
    assert.equal(profileInUse(dead.dir), false)
    assert.deepEqual(clearRestorableSession(dead.dir), { ok: true })
    assert.equal(existsSync(dead.sessions), false)
  } finally {
    chrome.stop()
    rmSync(live.dir, { recursive: true, force: true })
    rmSync(dead.dir, { recursive: true, force: true })
  }
})

test("a stale lock whose pid now belongs to another program is not a running Chrome", () => {
  const reused = profile(process.pid)
  try {
    assert.equal(pidLooksLikeChrome(process.pid), false)
    assert.equal(profileInUse(reused.dir), false)
    assert.equal(profileInUse(reused.dir, () => true), true, "the check is what decides")
    assert.deepEqual(clearRestorableSession(reused.dir), { ok: true })
    assert.equal(existsSync(reused.sessions), false)
  } finally {
    rmSync(reused.dir, { recursive: true, force: true })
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

test("only one command holds the run lock at a time, and a lock left by a dead process is taken over", () => {
  const base = mkdtempSync(path.join(tmpdir(), "progress-lock-"))
  try {
    const lockFile = path.join(base, "profile.lock")
    const first = acquireRunLock(lockFile)
    assert.equal(first.ok, true)
    const second = acquireRunLock(lockFile)
    assert.equal(second.ok, false)
    assert.match(second.ok ? "" : second.reason, /already running/)
    if (first.ok) first.release()
    assert.equal(existsSync(lockFile), false, "released")
    // A pid that cannot exist stands for a process that died holding the lock.
    writeFileSync(lockFile, "2147483646")
    const taken = acquireRunLock(lockFile)
    assert.equal(taken.ok, true)
    if (taken.ok) taken.release()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test("the process listening on a port is named, where the system can say", async () => {
  const server = createNetServer()
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  try {
    const port = (server.address() as AddressInfo).port
    const listeners = portListenerPids(port)
    // Where lsof is missing the answer is null, and the command then relies on Chrome's profile lock alone.
    if (listeners !== null) assert.deepEqual(listeners, [process.pid])
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test("the profile lock names the process that holds it, and nobody when there is no lock", () => {
  const base = mkdtempSync(path.join(tmpdir(), "progress-holder-"))
  try {
    assert.equal(lockHolderPid(base), null)
    symlinkSync("example-host-4321", path.join(base, "SingletonLock"))
    assert.equal(lockHolderPid(base), 4321)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})
