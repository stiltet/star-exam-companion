// Where the progress commands keep their browser profile, their output and their debugging port. Kept apart from the browser code so a
// test can read it without loading Playwright, and so the progress commands can never be pointed at the reading crawl's profile or port.
import { existsSync } from "node:fs"
import path from "node:path"
import { appDataFolder, physicalPath } from "../../../lib/exam-roots.ts"
import { SITE_DEFAULT } from "../reading/site.ts"

// PROGRESS_PROFILE_DIR replaces it (tests).
export function progressProfileFolder(): string {
  return process.env.PROGRESS_PROFILE_DIR || path.join(appDataFolder(), "progress-profile")
}

// The crawl's profile folder, which this command must never use.
export function crawlProfileFolder(): string {
  return process.env.READING_PROFILE_DIR || path.join(appDataFolder(), "cft-profile")
}

// The folder holding one progress file per exam. PROGRESS_OUT_DIR replaces it (tests).
export function progressOutFolder(): string {
  return process.env.PROGRESS_OUT_DIR || path.join(appDataFolder(), "progress")
}

export function progressPort(): number {
  return Number(process.env.PROGRESS_CDP_PORT || 9333)
}

// The Skills site's host, from the same setting the crawl reads (READING_SITE).
export function skillsHost(): string {
  return new URL(process.env.READING_SITE || SITE_DEFAULT).host
}

// Whether the folder, with its links resolved, sits inside a repository checkout (a .git file or folder in it or above it). Private
// data must never be where a commit can reach it.
export function insideCheckout(folder: string): boolean {
  let start: string
  try {
    start = physicalPath(folder)
  } catch {
    // A folder whose place cannot be told is not shown to be outside a checkout, so it is refused.
    return true
  }
  for (let current = start; ; current = path.dirname(current)) {
    if (existsSync(path.join(current, ".git"))) return true
    if (path.dirname(current) === current) return false
  }
}

// How long the path page may take to show its cards. PROGRESS_CARDS_WAIT_MS shortens it (tests); a value that is not a positive number is ignored.
export function progressCardsWaitMs(): number {
  const wanted = Number(process.env.PROGRESS_CARDS_WAIT_MS)
  return Number.isFinite(wanted) && wanted > 0 ? wanted : 30_000
}

// Stops with a reason when the profile or port could reach the crawl's browser.
export function wrongProfileReason(): string | null {
  if (!Number.isInteger(progressPort()) || progressPort() < 1024 || progressPort() > 65535) return "PROGRESS_CDP_PORT is not a port number between 1024 and 65535. Leave it unset to use 9333."
  try {
    if (physicalPath(progressProfileFolder()) === physicalPath(crawlProfileFolder())) return "PROGRESS_PROFILE_DIR is the crawl's profile folder. Leave it unset, or point it at a folder of its own."
  } catch (error) {
    // Returned as the reason the profile is refused: the caller prints it and stops.
    return error instanceof Error ? error.message : "PROGRESS_PROFILE_DIR cannot be resolved."
  }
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

