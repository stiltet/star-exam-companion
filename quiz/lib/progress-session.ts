// The progress profile is set to "Continue where you left off" so the sign-in survives. A headless start would then reopen the last
// session's tabs, and one of them could be a lesson, which Google counts as completed. The saved session is only the list of tabs to
// restore (cookies, settings and the sign-in live elsewhere), so it is deleted before Chrome starts and nothing is restored.
import { spawnSync } from "node:child_process"
import { chmodSync, lstatSync, mkdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"

const SESSION_ENTRIES = ["Sessions", "Current Session", "Last Session", "Current Tabs", "Last Tabs"]

// Whether the process is a Chrome: after a crash the lock stays, and its pid may later belong to an unrelated program. Where the process
// list cannot be read, a live process is taken to be Chrome (the safe answer: nothing is deleted under it).
export function pidLooksLikeChrome(pid: number): boolean {
  const listed = spawnSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" })
  if (listed.error || listed.status === null) return true
  return /chrom/i.test(listed.stdout)
}

// Whether a Chrome that is still running holds the profile: Chrome's own lock is a link named host-pid, and a lock left by a Chrome that
// died names a process that is gone, or one that is no longer a Chrome.
export function profileInUse(profile: string, looksLikeChrome: (pid: number) => boolean = pidLooksLikeChrome): boolean {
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
  } catch (error) {
    // EPERM means the process exists under another user: still alive. ESRCH means it is gone.
    if (!(error instanceof Error && "code" in error && error.code === "EPERM")) return false
  }
  return looksLikeChrome(pid)
}

// The pid in Chrome's own lock on the profile, or null where there is no lock or it cannot be read.
export function lockHolderPid(profile: string): number | null {
  try {
    const pid = Number(readlinkSync(path.join(profile, "SingletonLock")).split("-").pop())
    return Number.isInteger(pid) && pid > 0 ? pid : null
  } catch {
    // No lock yet, or not a link: nobody is named.
    return null
  }
}

// The pids of the processes listening on a TCP port on this machine, or null where the system cannot say (no lsof).
export function portListenerPids(port: number): number[] | null {
  const listed = spawnSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], { encoding: "utf8" })
  if (listed.error) return null
  return listed.stdout.split("\n").map(Number).filter((pid) => Number.isInteger(pid) && pid > 0)
}

// One progress command at a time per profile: an exclusive lock file holding this process's pid, created before Chrome is looked at or
// started and removed once Chrome has gone. A lock whose process is gone (a crash) is taken over.
export function acquireRunLock(lockFile: string): { ok: true; release: () => void } | { ok: false; reason: string } {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      writeFileSync(lockFile, String(process.pid), { flag: "wx", mode: 0o600 })
      return { ok: true, release: () => rmSync(lockFile, { force: true }) }
    } catch {
      // The file exists: whose is it?
    }
    const holder = Number(readFileSafe(lockFile))
    let alive = Number.isInteger(holder) && holder > 0
    if (alive) {
      try {
        process.kill(holder, 0)
      } catch (error) {
        // EPERM means the process exists under another user: still alive. ESRCH means it is gone.
        alive = error instanceof Error && "code" in error && error.code === "EPERM"
      }
    }
    if (alive) return { ok: false, reason: `Another progress command is already running (process ${holder}, lock ${lockFile}). Wait for it to finish, then run this again; if no such command runs, delete that lock file.` }
    rmSync(lockFile, { force: true })
  }
  return { ok: false, reason: "Another progress command took the run lock first. Wait for it to finish, then run this again." }
}

function readFileSafe(file: string): string {
  try {
    return readFileSync(file, "utf8").trim()
  } catch {
    // Gone between the check and the read: the caller sees an empty holder and takes the lock over.
    return ""
  }
}

// What to say when a Chrome holds the profile or the port. A headless fetch has no window to close, so the message names how to stop it.
export const CHROME_BUSY_HELP = "Close the progress:login window, or stop a fetch that is still running (a headless one has no window: pkill -f progress-profile), then run the command again."

export function clearRestorableSession(profile: string): { ok: true } | { ok: false; reason: string } {
  if (profileInUse(profile)) return { ok: false, reason: `Chrome already holds the progress profile. ${CHROME_BUSY_HELP}` }
  for (const entry of SESSION_ENTRIES) rmSync(path.join(profile, "Default", entry), { recursive: true, force: true })
  return { ok: true }
}

// A folder that holds the real account's sign-in or its progress is private to its owner, whether it is new or already there.
export function ensurePrivateFolder(folder: string): void {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  chmodSync(folder, 0o700)
}
