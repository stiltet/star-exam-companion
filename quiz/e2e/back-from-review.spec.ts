import type { Page } from "@playwright/test"
import { test, expect, readyOffline } from "./fixtures"

// In the installed app, Back from a reviewed exam returns to Progress at the same scroll, not to Home.
// The Review link moves inside the app (no page load), so Back goes back in history.
const standalone = () => {
  Object.defineProperty(navigator, "standalone", { value: true, configurable: true })
}

async function saveExams(page: Page, origin: string): Promise<string[]> {
  // Real question ids, since the server refuses an exam that asks one it does not know.
  const snapshot = (await (await page.request.get("/api/snapshot")).json()) as { snapshot: { items: { id: string }[] } }
  const [first, second] = snapshot.snapshot.items.map((item) => item.id)
  const exams = Array.from({ length: 12 }, (_, index) => ({
    id: crypto.randomUUID(),
    // Days back from now, since the Mac refuses an answer older than 400 days (OLDEST_MS in lib/score.ts).
    at: new Date(Date.now() - (12 - index) * 86_400_000).toISOString(),
    mode: "exam",
    asked: [first, second],
    missed: [first],
    seconds: 60,
  }))
  const saved = await page.request.post("/api/scores", { headers: { origin }, data: { answers: exams } })
  expect(await saved.json()).toMatchObject({ ok: true, rejected: [] })
  return exams.map((exam) => exam.id)
}

const backButton = (page: Page) => page.getByLabel("Back", { exact: true })

// Every page load starts storing the Mac's voice clips in the background, one request after another. A reload or a history step
// that cuts one off is reported by WebKit as an uncaught error. "networkidle" only says the network was quiet for a moment, which is not
// proof that the loop has finished. So a step that must not cut one off first waits for the page's own state: every clip stored, none
// left to ask for.
async function waitForVoiceStored(page: Page) {
  const { snapshot } = (await (await page.request.get("/api/snapshot")).json()) as { snapshot: { voice: Record<string, string> } }
  const wanted = [...new Set(Object.values(snapshot.voice).map((key) => `/api/speak/${key}`))]
  expect(wanted.length, "the Mac has voice clips for the page to store").toBeGreaterThan(0)
  await expect
    .poll(
      () =>
        page.evaluate(async (paths) => {
          const stored = new Set((await (await caches.open("quiz-voice")).keys()).map((request) => new URL(request.url).pathname))
          return paths.filter((path) => !stored.has(path)).length
        }, wanted),
      // Storing every clip into a cold WebKit cache can take longer than the 15 s an ordinary expect waits; the test's own limit is 60 s.
      { message: "every voice clip is stored on the device", timeout: 45_000 },
    )
    .toBe(0)
}

async function waitForScrollToSettle(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve) => {
    let lastY = window.scrollY
    let stillSince = performance.now()
    const check = () => {
      if (window.scrollY !== lastY) {
        lastY = window.scrollY
        stillSince = performance.now()
      }
      if (performance.now() - stillSince >= 200) resolve()
      else requestAnimationFrame(check)
    }
    requestAnimationFrame(check)
  }))
}

test.describe("in the installed app", () => {
  test.beforeEach(async ({ page }) => {
    await page.context().addInitScript(standalone)
  })

  test("Back from an exam review returns to Progress at the same scroll", async ({ page, baseURL }) => {
    await saveExams(page, baseURL!)
    await page.goto("/progress")
    await expect(backButton(page)).toBeVisible()
    const last = page.getByRole("link", { name: "Review →" }).last()
    await last.scrollIntoViewIfNeeded()
    await waitForScrollToSettle(page)
    const scrollBefore = await page.evaluate(() => window.scrollY)
    expect(scrollBefore).toBeGreaterThan(0)

    await last.click()
    await expect(page).toHaveURL(/\/exam#/)
    await expect(page.getByRole("heading", { name: "RESULTS", exact: true })).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.scrollY), { message: "the review starts at the top, in WebKit too" }).toBe(0)
    await backButton(page).click()
    await expect(page).toHaveURL(/\/progress$/)
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThanOrEqual(5)
  })

  test("a review opened from far down the Test exam page starts at the top", async ({ page, baseURL }) => {
    await saveExams(page, baseURL!)
    await page.goto("/exam")
    const link = page.getByRole("link", { name: "Review →" }).nth(8)
    await link.scrollIntoViewIfNeeded()
    await waitForScrollToSettle(page)
    expect(await page.evaluate(() => window.scrollY), "the list is scrolled down before the click").toBeGreaterThan(300)
    await link.click()
    await expect(page.getByRole("heading", { name: "RESULTS", exact: true })).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.scrollY), { message: "the review starts at the top, in WebKit too" }).toBe(0)
  })

  test("Back from a review opened far down the Test exam page returns the list at the same scroll", async ({ page, baseURL }) => {
    await saveExams(page, baseURL!)
    await page.goto("/exam")
    const link = page.getByRole("link", { name: "Review →" }).nth(8)
    await link.scrollIntoViewIfNeeded()
    await waitForScrollToSettle(page)
    const scrollBefore = await page.evaluate(() => window.scrollY)
    expect(scrollBefore).toBeGreaterThan(300)
    await link.click()
    await expect(page.getByRole("heading", { name: "RESULTS", exact: true })).toBeVisible()
    await waitForVoiceStored(page)
    await page.goBack()
    await expect(page.getByRole("link", { name: "Review →" }).first()).toBeVisible()
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThanOrEqual(5)
  })

  test("a review reached again with a reload or with Forward still starts at the top", async ({ page, baseURL }) => {
    await saveExams(page, baseURL!)
    await page.goto("/exam")
    const link = page.getByRole("link", { name: "Review →" }).nth(8)
    await link.scrollIntoViewIfNeeded()
    await waitForScrollToSettle(page)
    await link.click()
    await expect(page.getByRole("heading", { name: "RESULTS", exact: true })).toBeVisible()
    await waitForVoiceStored(page)
    await page.reload()
    await expect(page.getByRole("heading", { name: "RESULTS", exact: true })).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.scrollY), { message: "after a reload" }).toBe(0)
    await waitForVoiceStored(page)
    await page.goBack()
    await expect(page.getByRole("link", { name: "Review →" }).first()).toBeVisible()
    await waitForVoiceStored(page)
    await page.goForward()
    await expect(page.getByRole("heading", { name: "RESULTS", exact: true })).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.scrollY), { message: "after Forward" }).toBe(0)
  })

  test("an address that names two reviews opens the last one and is made single", async ({ page, baseURL }) => {
    const ids = await saveExams(page, baseURL!)
    await page.goto(`/exam#review=${ids[0]}#review=${ids[1]}`)
    await expect(page.getByRole("heading", { name: "RESULTS", exact: true })).toBeVisible()
    await expect(page.getByText("is not on this device yet")).toHaveCount(0)
    await expect.poll(() => new URL(page.url()).hash).toBe(`#review=${ids[1]}`)
    // A trailing # after the last review is dropped too.
    await page.goto(`/exam#review=${ids[0]}#review=${ids[1]}#`)
    await expect(page.getByRole("heading", { name: "RESULTS", exact: true })).toBeVisible()
    await expect.poll(() => new URL(page.url()).hash).toBe(`#review=${ids[1]}`)
  })

  test("Back from a review returns to Progress when Progress was reached by the menu, and Back again returns to where it came from", async ({ page, baseURL }) => {
    await saveExams(page, baseURL!)
    await page.goto("/study")
    await page.getByRole("button", { name: "Open menu" }).click()
    await page.getByRole("link", { name: "PROGRESS", exact: true }).click()
    await expect(page).toHaveURL(/\/progress$/)
    await page.getByRole("link", { name: "Review →" }).first().click()
    await expect(page).toHaveURL(/\/exam#/)
    await expect(page.getByRole("heading", { name: "RESULTS", exact: true })).toBeVisible()
    await backButton(page).click()
    await expect(page, "Back from a review is Progress, never Home").toHaveURL(/\/progress$/)
    await backButton(page).click()
    await expect(page).toHaveURL(/\/study$/)
  })

  test("Back from a review returns to Progress after a second review was opened", async ({ page, baseURL }) => {
    await saveExams(page, baseURL!)
    await page.goto("/progress")
    await page.getByRole("link", { name: "Review →" }).nth(1).click()
    await expect(page).toHaveURL(/\/exam#/)
    await expect(page.getByRole("heading", { name: "RESULTS", exact: true })).toBeVisible()
    await backButton(page).click()
    await expect(page).toHaveURL(/\/progress$/)
    await page.getByRole("link", { name: "Review →" }).nth(2).click()
    await expect(page.getByRole("heading", { name: "RESULTS", exact: true })).toBeVisible()
    await backButton(page).click()
    await expect(page).toHaveURL(/\/progress$/)
  })

  test("Back from a review opened on the Test exam page stays inside the app, never Home", async ({ page, baseURL }) => {
    await saveExams(page, baseURL!)
    await page.goto("/exam")
    await page.getByRole("link", { name: "Review →" }).first().click()
    await expect(page.getByRole("heading", { name: "RESULTS", exact: true })).toBeVisible()
    await backButton(page).click()
    await expect(page, "Back from a review is the Test exam page: not Home, and not still the review").toHaveURL(/\/exam$/)
  })

  test("Back after a glossary section link returns to the top of the glossary, not Home", async ({ page }) => {
    await page.goto("/glossary")
    await page.waitForSelector('[data-page-ready="true"]')
    await page.locator('main a[href^="#"]').nth(2).click()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100)
    await backButton(page).click()
    await expect(page).toHaveURL(/\/glossary$/)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(5)
  })

  test("Back after tapping the same-page link twice stays on the page", async ({ page }) => {
    await page.goto("/glossary")
    await page.waitForSelector('[data-page-ready="true"]')
    const link = page.locator('main a[href^="#"]').nth(2)
    await link.click()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100)
    await link.click()
    await backButton(page).click()
    await expect(page, "a link to the place already shown made no step, so Back does not leave").toHaveURL(/\/glossary#section-/)
  })

  test("Back after links to two glossary sections undoes them one at a time and never leaves the glossary", async ({ page }) => {
    await page.goto("/glossary")
    await page.waitForSelector('[data-page-ready="true"]')
    const links = page.locator('main a[href^="#"]')
    const first = await links.nth(2).getAttribute("href")
    await links.nth(2).click()
    await expect(page).toHaveURL(new RegExp(`/glossary${first}$`))
    await links.nth(4).click()
    await expect(page).not.toHaveURL(new RegExp(`/glossary${first}$`))
    await backButton(page).click()
    await expect(page, "the first Back undoes the second link").toHaveURL(new RegExp(`/glossary${first}$`))
    await page.waitForTimeout(600)
    await backButton(page).click()
    await expect(page, "the second Back undoes the first link and stays on the glossary").toHaveURL(/\/glossary$/)
  })

  test("a quick second tap on Back after a section link is one Back, not two", async ({ page }) => {
    await page.goto("/glossary")
    await page.waitForSelector('[data-page-ready="true"]')
    await page.locator('main a[href^="#"]').nth(2).click()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100)
    // Both taps arrive before the step back has finished, however busy the machine is.
    await backButton(page).evaluate((button) => { (button as HTMLElement).click(); (button as HTMLElement).click() })
    await page.waitForTimeout(1500)
    await expect(page, "one step back, still on the glossary").toHaveURL(/\/glossary$/)
  })

  test("a second tap on Back while the step back over a section link is still on its way is the same Back", async ({ page }) => {
    // A slow device: the step back arrives well after the second tap.
    await page.addInitScript(() => {
      const back = window.history.back.bind(window.history)
      window.history.back = () => void window.setTimeout(back, 3000)
    })
    await page.goto("/glossary")
    await page.waitForSelector('[data-page-ready="true"]')
    await page.locator('main a[href^="#"]').nth(2).click()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100)
    await backButton(page).click()
    await page.waitForTimeout(700)
    await backButton(page).evaluate((button) => (button as HTMLElement).click())
    await page.waitForTimeout(1500)
    await expect(page, "the second tap did not start another move").toHaveURL(/\/glossary#section-/)
    await page.waitForTimeout(2500)
    await expect(page, "one step back, still on the glossary").toHaveURL(/\/glossary$/)
  })

  test("the Back button sits 2rem from the left and bottom edges", async ({ page }) => {
    await page.goto("/progress")
    const box = await backButton(page).boundingBox()
    const viewport = page.viewportSize()!
    expect(box!.x).toBeCloseTo(32, 0)
    expect(viewport.height - (box!.y + box!.height)).toBeCloseTo(32, 0)
  })

  test("Back on a page opened directly goes up one level", async ({ page }) => {
    await page.goto("/study/fundamentals")
    await backButton(page).click()
    await expect(page).toHaveURL(/\/study$/)
  })

  test.describe("with the Mac unreachable", () => {
    test.use({ offlineNetwork: true })

    test("Back from an exam review returns to Progress", async ({ context, page, baseURL }) => {
      await saveExams(page, baseURL!)
      await page.goto("/progress")
      await readyOffline(page)
      await page.waitForLoadState("networkidle")
      await expect(page.getByRole("link", { name: "Review →" }).first()).toBeVisible()
      await context.setOffline(true)
      await page.getByRole("link", { name: "Review →" }).last().click()
      await expect(page).toHaveURL(/\/exam#/)
      await expect(page.getByRole("heading", { name: "RESULTS", exact: true })).toBeVisible()
      await backButton(page).click()
      await expect(page).toHaveURL(/\/progress$/)
    })
  })
})

test("a browser tab keeps native history scroll and shows no floating Back button", async ({ page, baseURL }) => {
  await saveExams(page, baseURL!)
  await page.goto("/")

  await page.getByRole("button", { name: "Open menu" }).click()
  await page.getByRole("link", { name: "PROGRESS", exact: true }).click()
  await expect(page).toHaveURL(/\/progress$/)
  await page.getByRole("button", { name: "Open menu" }).click()
  await page.getByRole("link", { name: "STUDY", exact: true }).click()
  await expect(page).toHaveURL(/\/study$/)
  await page.getByRole("button", { name: "Open menu" }).click()
  await page.getByRole("link", { name: "PROGRESS", exact: true }).click()
  await expect(page).toHaveURL(/\/progress$/)

  const maxScroll = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)
  expect(maxScroll).toBeGreaterThan(200)
  await page.evaluate(() => window.scrollTo(0, 200))
  const laterPosition = await page.evaluate(() => window.scrollY)
  expect(laterPosition).toBe(200)

  await waitForVoiceStored(page)
  await page.goBack()
  await expect(page).toHaveURL(/\/study$/)
  await waitForVoiceStored(page)
  await page.goBack()
  await expect(page).toHaveURL(/\/progress$/)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(5)
  await expect(backButton(page)).toHaveCount(0)
})
