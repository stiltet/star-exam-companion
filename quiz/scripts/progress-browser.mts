// The browser the progress commands share: a Chrome for Testing on a profile folder of its own, `progress-profile`, which holds the
// owner's REAL Google account. It is never the reading crawl's `cft-profile` (the secondary account) and it never uses the crawl's
// debugging port, so neither command can reach the other's Chrome. The fetch always starts its own Chrome and never attaches to one.
import { spawn, type ChildProcess } from "node:child_process"
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { isRefusedNavigation } from "../vendors/google/progress/progress-guard.ts"
import { CHROME_BUSY_HELP, acquireRunLock, clearRestorableSession, ensurePrivateFolder, lockHolderPid, portListenerPids } from "../vendors/google/progress/progress-session.ts"
import { progressPort, progressProfileFolder } from "../vendors/google/progress/progress-settings.ts"
import { SITE, sleep } from "./reading-browser.mts"

export { crawlProfileFolder, insideCheckout, progressCardsWaitMs, progressOutFolder, progressPort, progressProfileFolder, wrongProfileReason } from "../vendors/google/progress/progress-settings.ts"

export type ProgressBrowser = {
  context: BrowserContext
  page: Page
  // Navigations the guard refused (see vendors/google/progress/progress-guard.ts), as host and path.
  blocked: string[]
  // The pages the guard lets the tab open next, as exact addresses (pathnames). The account page is always allowed. A call replaces the
  // earlier list, so an exam's pages are never open while the next exam is read.
  allowPages: (pathnames: string[]) => void
  // Adds exact pathnames to the list (the quiz pages of a course whose own page has been read).
  addPages: (pathnames: string[]) => void
  // More tabs of its own, opened together, so several pages can be read at once. They sit under the same guard. Every other extra tab
  // is still closed unread. The caller closes the ones it got.
  openWorkers: (count: number) => Promise<Page[]>
  close: () => Promise<void>
}

// Stops the Chrome and the helpers in its process group (it was started detached, as its own group leader), so none keeps the profile
// and the port. Where a group cannot be signalled, the Chrome itself is.
function signalChrome(child: ChildProcess, signal: NodeJS.Signals): void {
  try {
    if (child.pid) process.kill(-child.pid, signal)
  } catch {
    child.kill(signal)
  }
}

// Starts a headless Chrome on the progress profile and returns one tab of its own. The saved session is deleted first, so Chrome restores no
// tabs ("Continue where you left off" would reopen the last ones, perhaps a lesson); the guard is installed before any page of ours exists,
// and a page that still appears is closed at once, unread. A reason comes back when Chrome cannot be started (the login window still open,
// the port taken, Chrome for Testing not installed).
export async function openProgressBrowser(): Promise<{ opened: ProgressBrowser } | { reason: string }> {
  const port = progressPort()
  const endpoint = `http://127.0.0.1:${port}`
  const profile = progressProfileFolder()
  // One progress command at a time: the lock comes before the port and the profile are looked at, and is held until Chrome has gone.
  let unlock = (): void => {}
  try {
    ensurePrivateFolder(profile)
    const lock = acquireRunLock(`${profile}.lock`)
    if (!lock.ok) return { reason: lock.reason }
    unlock = lock.release
  } catch (error) {
    return { reason: `Could not prepare the progress profile (${error instanceof Error ? error.message.split("\n")[0] : String(error)}).` }
  }
  // However this command ends, a Chrome it started must not be left holding the profile and the port, and the lock must not be left
  // behind. The handlers go in right after the lock, so an interrupt during the probe or the start is covered too.
  let child: ChildProcess | undefined
  let exited = false
  let goneWait: Promise<void> | undefined
  const onExit = (): void => {
    if (child && !exited) signalChrome(child, "SIGKILL")
    unlock()
  }
  // An interrupt stops the Chrome and waits (a few seconds at most) until it has gone before the command ends and the lock goes.
  // A second interrupt while it waits ends the command at once (process.exit still runs the exit handler, so the lock goes).
  let interrupted = false
  const onSignal = async (signal: NodeJS.Signals): Promise<void> => {
    if (interrupted) process.exit(signal === "SIGINT" ? 130 : 143)
    interrupted = true
    if (child && !exited) signalChrome(child, "SIGKILL")
    if (goneWait && !exited) await Promise.race([goneWait, sleep(2_000)])
    process.exit(signal === "SIGINT" ? 130 : 143)
  }
  const onInterrupt = (): void => void onSignal("SIGINT")
  const onTerminate = (): void => void onSignal("SIGTERM")
  process.once("exit", onExit)
  process.on("SIGINT", onInterrupt)
  process.on("SIGTERM", onTerminate)
  const release = (): void => {
    process.off("SIGINT", onInterrupt)
    process.off("SIGTERM", onTerminate)
    process.off("exit", onExit)
  }
  const leave = (): void => {
    release()
    unlock()
  }
  if (await chromium.connectOverCDP(endpoint).then((found) => found.close().then(() => true), () => false)) {
    leave()
    return { reason: `Something already listens on port ${port}. ${CHROME_BUSY_HELP} It never attaches to a running Chrome.` }
  }
  let spawned: ChildProcess
  try {
    const cleared = clearRestorableSession(profile)
    if (!cleared.ok) {
      leave()
      return { reason: cleared.reason }
    }
    spawned = spawn(chromium.executablePath(), ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`], { stdio: "ignore", detached: true })
  } catch (error) {
    leave()
    return { reason: `Could not start Chrome for Testing (${error instanceof Error ? error.message.split("\n")[0] : String(error)}). Install it once with: pnpm e2e:install` }
  }
  child = spawned
  spawned.unref()
  let spawnError: string | null = null
  const gone = new Promise<void>((resolve) => spawned.on("exit", () => { exited = true; resolve() }))
  goneWait = gone
  // A browser that is not installed fails here, after the spawn call returned.
  spawned.on("error", (error) => {
    spawnError = error.message.split("\n")[0] ?? "unknown error"
    exited = true
  })
  // Stops what is left of the Chrome and waits until it has gone, so the lock and the handlers outlive it.
  const killAndWait = async (): Promise<void> => {
    if (exited) return
    signalChrome(spawned, "SIGKILL")
    await Promise.race([gone, sleep(2_000)])
  }
  // Asks Chrome to leave, waits a few seconds, then kills what is left. The handlers stay installed until Chrome has gone, so an interrupt
  // that arrives meanwhile still stops it.
  const stopChrome = async (): Promise<void> => {
    if (!exited) {
      signalChrome(spawned, "SIGTERM")
      await Promise.race([gone, sleep(5_000)])
    }
    await killAndWait()
    leave()
  }
  try {
    let browser: Browser | undefined
    let foreign = false
    for (let attempt = 0; attempt < 40 && !browser && !exited && !foreign; attempt += 1) {
      const found = await chromium.connectOverCDP(endpoint).catch(() => undefined)
      if (found) {
        // The Chrome on the port must be the one this command started: the process listening on the port is that Chrome (where the system
        // can say), and Chrome's lock on the profile names it too. Another program that took the port is left alone, and is never closed.
        const listeners = portListenerPids(port)
        const holder = lockHolderPid(profile)
        // The browser process that answers over the connection must be ours too, which holds where no tool can list the listeners.
        const answering = await found.newBrowserCDPSession().then((cdp) => cdp.send("SystemInfo.getProcessInfo"), () => null)
        const browserPid = answering?.processInfo.find((info) => info.type === "browser")?.id
        const ours = holder === spawned.pid && browserPid === spawned.pid && (listeners === null || listeners.includes(spawned.pid))
        if (ours) browser = found
        else {
          await found.close().catch(() => {})
          foreign = (browserPid !== undefined && browserPid !== spawned.pid) || (listeners !== null && !listeners.includes(spawned.pid as number))
        }
      }
      if (!browser && !foreign) await sleep(500)
    }
    if (!browser) {
      await stopChrome()
      return {
        reason: foreign
          ? `The program answering on port ${port} is not the Chrome this command started. ${CHROME_BUSY_HELP} It never attaches to a running Chrome.`
          : spawnError
            ? `Could not start Chrome for Testing (${spawnError}). Install it once with: pnpm e2e:install`
            : `Could not start Chrome on the progress profile. ${CHROME_BUSY_HELP}`,
      }
    }
    const connected = browser
    const context = connected.contexts()[0] as BrowserContext
    const site = new URL(SITE)
    const blocked: string[] = []
    let allowedPaths: string[] = []
    // The guard comes first, before any page of ours exists, so a page Chrome restored or opened is already under it.
    await context.route("**/*", (route) => {
      const request = route.request()
      if (request.isNavigationRequest()) {
        let refused: boolean
        try {
          refused = isRefusedNavigation({ url: request.url(), topLevel: request.frame().parentFrame() === null, siteHost: site.host, allowedPaths })
        } catch {
          // A request whose frame cannot be read (a worker's) is not one of the page's navigations; refusing it is the safe answer.
          refused = true
        }
        if (refused) {
          try {
            const url = new URL(request.url())
            blocked.push(`${url.host}${url.pathname}`)
          } catch {
            blocked.push("unreadable address")
          }
          return route.abort()
        }
      }
      return route.continue()
    })
    const page = await context.newPage()
    for (const old of context.pages()) if (old !== page) await old.close().catch(() => {})
    // True only while openWorkers creates its tabs; any other extra tab (a popup) is closed at once.
    let openingWorkers = false
    context.on("page", (extra) => {
      if (extra !== page && !openingWorkers) void extra.close().catch(() => {})
    })
    return {
      opened: {
        context,
        page,
        blocked,
        allowPages: (pathnames) => {
          allowedPaths = [...pathnames]
        },
        addPages: (pathnames) => {
          allowedPaths = [...allowedPaths, ...pathnames]
        },
        openWorkers: async (count) => {
          openingWorkers = true
          try {
            const pages: Page[] = []
            for (let index = 0; index < count; index += 1) pages.push(await context.newPage())
            return pages
          } finally {
            openingWorkers = false
          }
        },
        close: async () => {
          await page.close().catch(() => {})
          await connected.newBrowserCDPSession().then((closer) => closer.send("Browser.close")).catch(() => {})
          await connected.close().catch(() => {})
          // A Chrome that does not leave in a few seconds is killed, so it never keeps the profile and the port. The interrupt handlers
          // and the run lock go only after it has gone.
          if (!exited) await Promise.race([gone, sleep(5_000)])
          await killAndWait()
          leave()
        },
      },
    }
  } catch (error) {
    await stopChrome()
    throw error
  }
}
