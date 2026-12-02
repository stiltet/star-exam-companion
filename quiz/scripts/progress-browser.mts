// The browser the progress commands share: a Chrome for Testing on a profile folder of its own, `progress-profile`, which holds the
// owner's REAL Google account. It is never the reading crawl's `cft-profile` (the secondary account) and it never uses the crawl's
// debugging port, so neither command can reach the other's Chrome. The fetch always starts its own Chrome and never attaches to one.
import { spawn, type ChildProcess } from "node:child_process"
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { progressPort, progressProfileFolder } from "../lib/progress-settings.ts"
import { SITE, sleep } from "./reading-browser.mts"

export { crawlProfileFolder, progressOutFolder, progressPort, progressProfileFolder, wrongProfileReason } from "../lib/progress-settings.ts"

export type ProgressBrowser = {
  context: BrowserContext
  page: Page
  // Top-level navigations (of any tab, popups included) the guard refused (anything but the account page and the allowed path page).
  blocked: string[]
  // The one learning path page the guard lets the tab open next (a path number). The account page is always allowed.
  allowPath: (number: number) => void
  close: () => Promise<void>
}

// Starts a headless Chrome on the progress profile and returns one tab of its own. Pages Chrome restored from the last session
// ("Continue where you left off") are closed at once, unread, and so is any page that opens later. Null with a reason when Chrome
// cannot be started (the login window still open, or the port taken).
export async function openProgressBrowser(): Promise<{ opened: ProgressBrowser } | { reason: string }> {
  const port = progressPort()
  const endpoint = `http://127.0.0.1:${port}`
  if (await chromium.connectOverCDP(endpoint).then((found) => found.close().then(() => true), () => false)) {
    return { reason: `Something already listens on port ${port}; not attaching to it.` }
  }
  const child: ChildProcess = spawn(chromium.executablePath(), ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${progressProfileFolder()}`], { stdio: "ignore", detached: true })
  child.unref()
  let exited = false
  child.on("exit", () => { exited = true })
  let browser: Browser | undefined
  for (let attempt = 0; attempt < 40 && !browser && !exited; attempt += 1) {
    browser = await chromium.connectOverCDP(endpoint).catch(() => undefined)
    if (!browser) await sleep(500)
  }
  if (!browser) {
    child.kill()
    return { reason: "Could not start Chrome on the progress profile. Is the progress:login window still open?" }
  }
  const connected = browser
  const context = connected.contexts()[0] as BrowserContext
  const page = await context.newPage()
  for (const old of context.pages()) if (old !== page) await old.close().catch(() => {})
  context.on("page", (extra) => {
    if (extra !== page) void extra.close().catch(() => {})
  })
  const site = new URL(SITE)
  const blocked: string[] = []
  let allowedPath = ""
  await context.route("**/*", (route) => {
    const request = route.request()
    if (request.isNavigationRequest() && request.frame().parentFrame() === null) {
      const url = new URL(request.url())
      const allowed = url.protocol === "about:" || (url.host === site.host && (url.pathname === "/users/edit" || url.pathname === allowedPath))
      if (!allowed) {
        blocked.push(`${url.host}${url.pathname}`)
        return route.abort()
      }
    }
    return route.continue()
  })
  return {
    opened: {
      context,
      page,
      blocked,
      allowPath: (number) => {
        allowedPath = `/paths/${number}`
      },
      close: async () => {
        await page.close().catch(() => {})
        await connected.newBrowserCDPSession().then((closer) => closer.send("Browser.close")).catch(() => {})
        await connected.close().catch(() => {})
      },
    },
  }
}
