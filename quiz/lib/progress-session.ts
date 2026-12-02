// The progress profile is set to "Continue where you left off" so the sign-in survives. A headless start would then reopen the last
// session's tabs, and one of them could be a lesson, which Google counts as completed. The saved session is only the list of tabs to
// restore (cookies, settings and the sign-in live elsewhere), so it is deleted before Chrome starts and nothing is restored.
import { chmodSync, lstatSync, mkdirSync, readlinkSync, rmSync } from "node:fs"
import path from "node:path"

const SESSION_ENTRIES = ["Sessions", "Current Session", "Last Session", "Current Tabs", "Last Tabs"]

// Whether a Chrome that is still running holds the profile: Chrome's own lock is a link named host-pid, and a lock left by a Chrome that
// died names a process that is gone.
export function profileInUse(profile: string): boolean {
  let target: string
  try {
    lstatSync(path.join(profile, "SingletonLock"))
    target = readlinkSync(path.join(profile, "SingletonLock"))
  } catch {
    // No lock, or one that cannot be read as a link: no Chrome holds the profile.
    return false
  }
  const pid = Number(target.split("-").pop())
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM means the process exists under another user: still in use. ESRCH means it is gone.
    return error instanceof Error && "code" in error && error.code === "EPERM"
  }
}

export function clearRestorableSession(profile: string): { ok: true } | { ok: false; reason: string } {
  if (profileInUse(profile)) return { ok: false, reason: "Chrome already holds the progress profile (is the progress:login window still open?). Close it and run the command again." }
  for (const entry of SESSION_ENTRIES) rmSync(path.join(profile, "Default", entry), { recursive: true, force: true })
  return { ok: true }
}

// A folder that holds the real account's sign-in or its progress is private to its owner, whether it is new or already there.
export function ensurePrivateFolder(folder: string): void {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  chmodSync(folder, 0o700)
}
