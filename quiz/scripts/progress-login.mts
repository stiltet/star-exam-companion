// pnpm progress:login
//
// Opens Chrome for Testing, with a window, on the progress profile, so the owner signs in by hand to Google Skills with the real
// account, once. It types nothing and clicks nothing. An agent never runs this command: it is headed. Close the window on the Google
// Skills home page, never on a lesson, because progress:fetch refuses to start while the window is open.
import { spawn } from "node:child_process"
import { mkdir } from "node:fs/promises"
import { chromium } from "@playwright/test"
import { SITE } from "./reading-browser.mts"
import { progressProfileFolder, wrongProfileReason } from "./progress-browser.mts"

const wrong = wrongProfileReason()
if (wrong) {
  console.error(`✖ ${wrong}`)
  process.exit(1)
}
await mkdir(progressProfileFolder(), { recursive: true })
console.log("Opening Chrome for Testing on the progress profile.")
console.log("  1. Press Sign in, then Sign in with Google, and choose your real account.")
console.log("  2. Close the window on the Google Skills home page, not on a lesson.")
const child = spawn(chromium.executablePath(), [`--user-data-dir=${progressProfileFolder()}`, `${SITE}/`], { stdio: "ignore" })
child.on("exit", () => {
  console.log("Window closed. Next: pnpm progress:fetch")
})
