// Where the progress commands keep their browser profile, their output and their debugging port. Kept apart from the browser code so a
// test can read it without loading Playwright, and so the progress commands can never be pointed at the reading crawl's profile or port.
import { homedir } from "node:os"
import path from "node:path"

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

// Stops with a reason when the profile or port could reach the crawl's browser.
export function wrongProfileReason(): string | null {
  if (!Number.isInteger(progressPort()) || progressPort() < 1024 || progressPort() > 65535) return "PROGRESS_CDP_PORT is not a port number between 1024 and 65535."
  if (path.resolve(progressProfileFolder()) === path.resolve(crawlProfileFolder())) return "PROGRESS_PROFILE_DIR is the crawl's profile folder."
  if (progressPort() === 9222 || progressPort() === Number(new URL(process.env.READING_CDP_URL || "http://127.0.0.1:9222").port)) {
    return "The progress debugging port is the crawl's port."
  }
  return null
}

