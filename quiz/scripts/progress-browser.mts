// The browser the progress commands share: a Chrome for Testing on a profile folder of its own, `progress-profile`, which holds the
// owner's REAL Google account. It is never the reading crawl's `cft-profile` (the secondary account) and it never uses the crawl's
// debugging port, so neither command can reach the other's Chrome. The fetch always starts its own Chrome and never attaches to one.
import { spawn, type ChildProcess } from "node:child_process"
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { clearRestorableSession, ensurePrivateFolder } from "../lib/progress-session.ts"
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

// Starts a headless Chrome on the progress profile and returns one tab of its own. The saved session is deleted first, so Chrome restores no
// tabs ("Continue where you left off" would reopen the last ones, perhaps a lesson); a page that still appears is closed at once, unread. Null with a reason when Chrome
// cannot be started (the login window still open, or the port taken).
export async function openProgressBrowser(): Promise<{ opened: ProgressBrowser } | { reason: string }> {
  const port = progressPort()
  const endpoint = `http://127.0.0.1:${port}`
  if (await chromium.connectOverCDP(endpoint).then((found) => found.close().then(() => true), () => false)) {
    return { reason: `Something already listens on port ${port} (an earlier progress fetch, or the progress:login window, may still be open). Close it and run the command again; it never attaches to a running Chrome.` }
  }
  let child: ChildProcess
  try {
    ensurePrivateFolder(progressProfileFolder())
    const cleared = clearRestorableSession(progressProfileFolder())
    if (!cleared.ok) return { reason: cleared.reason }
    child = spawn(chromium.executablePath(), ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${progressProfileFolder()}`], { stdio: "ignore", detached: true })
  } catch (error) {
    return { reason: `Could not start Chrome for Testing (${error instanceof Error ? error.message.split("\n")[0] : String(error)}). Install it once with: pnpm e2e:install` }
  }
  child.unref()
  let exited = false
  const gone = new Promise<void>((resolve) => child.on("exit", () => { exited = true; resolve() }))
  // Ctrl-C or a kill must not leave a headless Chrome holding the profile and the port.
  const onSignal = (): void => {
    child.kill()
    process.exit(130)
  }
  process.once("SIGINT", onSignal)
  process.once("SIGTERM", onSignal)
  const stopChrome = (): void => {
    process.off("SIGINT", onSignal)
    process.off("SIGTERM", onSignal)
    child.kill()
  }
  try {
    let browser: Browser | undefined
    for (let attempt = 0; attempt < 40 && !browser && !exited; attempt += 1) {
      browser = await chromium.connectOverCDP(endpoint).catch(() => undefined)
      if (!browser) await sleep(500)
    }
    if (!browser) {
      stopChrome()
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
      if (request.isNavigationRequest()) {
        const url = new URL(request.url())
        const onSite = url.host === site.host
        const allowedPage = url.pathname === "/users/edit" || url.pathname === allowedPath
        // A tab or popup (top level) may open only the account page and the allowed path page. A frame inside a page may load anything
        // except another page of the site itself, so an embedded lesson is refused too while the page's own widgets still load.
        const refused = request.frame().parentFrame() === null ? !(url.protocol === "about:" || (onSite && allowedPage)) : onSite && !allowedPage
        if (refused) {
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
          process.off("SIGINT", onSignal)
          process.off("SIGTERM", onSignal)
          await page.close().catch(() => {})
          await connected.newBrowserCDPSession().then((closer) => closer.send("Browser.close")).catch(() => {})
          await connected.close().catch(() => {})
          // A Chrome that does not leave in a few seconds is killed, so it never keeps the profile and the port.
          await Promise.race([gone, sleep(5_000)])
          if (!exited) child.kill("SIGKILL")
        },
      },
    }
  } catch (error) {
    stopChrome()
    throw error
  }
}
