// Where the progress commands keep their browser profile, their output and their debugging port. Kept apart from the browser code so a
// test can read it without loading Playwright, and so the progress commands can never be pointed at the reading crawl's profile or port.
import { existsSync, readlinkSync, realpathSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { SITE_DEFAULT } from "../reading/site.ts"

const SUPPORT = (): string => {
  const base = process.platform === "darwin"
    ? path.join(homedir(), "Library", "Application Support")
    : process.platform === "win32"
      ? process.env.APPDATA || path.join(homedir(), "AppData", "Roaming")
      : process.env.XDG_DATA_HOME || path.join(homedir(), ".local", "share")
  return path.join(base, "star-exam-companion")
}

// PROGRESS_PROFILE_DIR replaces it (tests).
export function progressProfileFolder(): string {
  return process.env.PROGRESS_PROFILE_DIR || path.join(SUPPORT(), "progress-profile")
}

// The crawl's profile folder, which this command must never use.
export function crawlProfileFolder(): string {
  return process.env.READING_PROFILE_DIR || path.join(SUPPORT(), "cft-profile")
}

// The folder holding one progress file per exam. PROGRESS_OUT_DIR replaces it (tests).
export function progressOutFolder(): string {
  return process.env.PROGRESS_OUT_DIR || path.join(SUPPORT(), "progress")
}

export function progressPort(): number {
  return Number(process.env.PROGRESS_CDP_PORT || 9333)
}

// The Skills site's host, from the same setting the crawl reads (READING_SITE).
export function skillsHost(): string {
  return new URL(process.env.READING_SITE || SITE_DEFAULT).host
}

// The folder with every link in its path resolved, also where the folder or a link's target does not exist yet: the deepest part that
// exists is resolved, and a link that points at nothing is followed to where it would lead. So a link to a folder not created yet
// is caught as that folder.
export function canonicalPath(folder: string, depth = 0): string {
  const full = path.resolve(folder)
  try {
    return realpathSync(full)
  } catch {
    // Not resolvable as it stands: the parts that do not exist yet are handled below.
  }
  const parent = path.dirname(full)
  if (parent === full) return full
  let target: string | null = null
  try {
    target = readlinkSync(full)
  } catch {
    // Not a link: it simply does not exist yet.
  }
  if (target !== null && depth < 20) return canonicalPath(path.resolve(parent, target), depth + 1)
  return path.join(canonicalPath(parent, depth), path.basename(full))
}

// Whether the folder, with its links resolved, sits inside a repository checkout (a .git file or folder in it or above it). Private
// data must never be where a commit can reach it.
export function insideCheckout(folder: string): boolean {
  for (let current = canonicalPath(folder); ; current = path.dirname(current)) {
    if (existsSync(path.join(current, ".git"))) return true
    if (path.dirname(current) === current) return false
  }
}

function realFolder(folder: string): string {
  return canonicalPath(folder)
}

// How long the path page may take to show its cards. PROGRESS_CARDS_WAIT_MS shortens it (tests); a value that is not a positive number is ignored.
export function progressCardsWaitMs(): number {
  const wanted = Number(process.env.PROGRESS_CARDS_WAIT_MS)
  return Number.isFinite(wanted) && wanted > 0 ? wanted : 30_000
}

// Stops with a reason when the profile or port could reach the crawl's browser.
export function wrongProfileReason(): string | null {
  if (!Number.isInteger(progressPort()) || progressPort() < 1024 || progressPort() > 65535) return "PROGRESS_CDP_PORT is not a port number between 1024 and 65535. Leave it unset to use 9333."
  if (realFolder(progressProfileFolder()) === realFolder(crawlProfileFolder())) return "PROGRESS_PROFILE_DIR is the crawl's profile folder. Leave it unset, or point it at a folder of its own."
  if (insideCheckout(progressProfileFolder())) return "PROGRESS_PROFILE_DIR is inside a repository checkout. The signed-in profile must stay outside it."
  let crawlPort: number
  try {
    crawlPort = Number(new URL(process.env.READING_CDP_URL || "http://127.0.0.1:9222").port)
  } catch {
    // The parse error adds nothing to the refusal below, which names the setting and says how to fix it.
    return "READING_CDP_URL is not an address. Fix it or leave it unset."
  }
  if (progressPort() === 9222 || progressPort() === crawlPort) {
    return "The progress debugging port is the crawl's port. Leave PROGRESS_CDP_PORT unset to use 9333."
  }
  return null
}

