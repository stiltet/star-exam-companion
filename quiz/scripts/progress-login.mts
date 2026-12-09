// pnpm progress:login
//
// Opens Chrome for Testing, with a window, on the progress profile, so the owner signs in by hand to Google Skills with the real
// account, once. It types nothing and clicks nothing. An agent never runs this command: it is headed. Close the window on the Google
// Skills home page, never on a lesson, because progress:fetch refuses to start while the window is open.
import { spawn } from "node:child_process"
import { chromium } from "@playwright/test"
import { CHROME_BUSY_HELP, clearRestorableSession, ensurePrivateFolder, profileInUse } from "../vendors/google/progress/progress-session.ts"
import { SITE } from "./reading-browser.mts"
import { progressProfileFolder, wrongProfileReason } from "./progress-browser.mts"

const wrong = wrongProfileReason()
if (wrong) {
  console.error(`✖ ${wrong}`)
  process.exit(1)
}
if (profileInUse(progressProfileFolder())) {
  console.error(`✖ Chrome already holds the progress profile. ${CHROME_BUSY_HELP}`)
  process.exit(1)
}
ensurePrivateFolder(progressProfileFolder())
// "Continue where you left off" would reopen the last session's tabs, perhaps a lesson, which Google counts as completed: the saved
// session is deleted before the window opens, as the fetch does.
const cleared = clearRestorableSession(progressProfileFolder())
if (!cleared.ok) {
  console.error(`✖ ${cleared.reason}`)
  process.exit(1)
}
console.log("Opening Chrome for Testing on the progress profile.")
console.log("  1. Press Sign in, then Sign in with Google, and choose your real account.")
console.log("  2. Close the window on the Google Skills home page, not on a lesson.")
const child = spawn(chromium.executablePath(), [`--user-data-dir=${progressProfileFolder()}`, `${SITE}/`], { stdio: "ignore" })
// A Chrome that is not installed fails after the spawn call returned: say so, and never print the success line.
child.on("error", (error) => {
  console.error(`✖ Could not start Chrome for Testing (${error.message.split("\n")[0]}). Install it once with: pnpm e2e:install`)
  process.exit(1)
})
child.on("exit", (code) => {
  if (code === 0) console.log("Window closed. Next: pnpm progress:fetch")
  else {
    console.error(`✖ Chrome for Testing stopped with ${code === null ? "a signal" : `exit code ${code}`}, so the sign-in may not have been saved. Run pnpm progress:login again.`)
    process.exit(1)
  }
})
