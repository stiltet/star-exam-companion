import { test, expect } from "./fixtures"

// Covers the one hover for links in app/globals.css, components/site-header-view.tsx (the logo and title) and components/atoms/icon-button.tsx (the status icon).
const style = (locator: ReturnType<import("@playwright/test").Page["locator"]>) =>
  locator.evaluate((element) => {
    const s = getComputedStyle(element)
    return { weight: s.fontWeight, line: s.textDecorationLine, thickness: s.textDecorationThickness, opacity: s.opacity }
  })

test("an underlined text link keeps its line and turns bold with a thicker line on hover", async ({ page }) => {
  await page.goto("/progress")
  const link = page.locator("footer").getByRole("link", { name: "ABOUT" })
  await link.scrollIntoViewIfNeeded()
  const rest = await style(link)
  expect(rest.weight).toBe("400")
  expect(rest.line).toContain("underline")
  await link.hover()
  const hovered = await style(link)
  expect(hovered.weight).toBe("700")
  expect(hovered.line).toContain("underline")
  expect(hovered.thickness).not.toBe(rest.thickness)
})

test("a link that is bold already still shows a hover", async ({ page }) => {
  await page.goto("/glossary")
  const link = page.getByRole("link", { name: /^Source/ }).first()
  await link.scrollIntoViewIfNeeded()
  const rest = await style(link)
  await link.hover()
  expect((await style(link)).thickness).not.toBe(rest.thickness)
})

test("the logo title is plain like the menu links and turns bold on hover, and the icons lighten", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto("/progress")
  const logo = page.locator("header a[href='/']").first()
  const title = logo.locator("span").first()
  const icon = logo.locator("img")
  const menuLink = page.locator("header nav a[href='/practice']")
  const filter = (locator: ReturnType<typeof page.locator>) => locator.evaluate((element) => getComputedStyle(element).filter)
  const colour = (locator: ReturnType<typeof page.locator>) => locator.evaluate((element) => getComputedStyle(element).color)
  const rest = await style(title)
  expect(rest.weight).toBe((await style(menuLink)).weight)
  expect(rest.weight).toBe("400")
  expect(await colour(title)).toBe(await colour(menuLink))
  expect(await filter(icon)).toBe("none")
  await logo.hover()
  const hovered = await style(title)
  expect(hovered.weight).toBe("700")
  expect(hovered.line).not.toContain("underline")
  expect(await filter(icon)).toBe("brightness(1.25)")
  await menuLink.hover()
  expect((await style(menuLink)).weight).toBe("700")
  const status = page.locator("header button[aria-controls='saving-panel']")
  expect(await filter(status)).toBe("none")
  await status.hover()
  expect(await filter(status)).toBe("brightness(1.25)")
})

test("a filled button turns into an outlined one on hover, as an outlined one turns into a filled one", async ({ page }) => {
  await page.goto("/")
  const colours = (locator: ReturnType<typeof page.locator>) => locator.evaluate((element) => ({ background: getComputedStyle(element).backgroundColor, text: getComputedStyle(element).color }))
  const filled = page.locator("main").getByRole("link", { name: /start studying/i })
  const outlined = page.locator("main").getByRole("link", { name: /^test exam/i })
  const filledRest = await colours(filled)
  const outlinedRest = await colours(outlined)
  expect(filledRest).not.toEqual(outlinedRest)
  await filled.hover()
  expect(await colours(filled)).toEqual(outlinedRest)
  await outlined.hover()
  expect(await colours(outlined)).toEqual(filledRest)
})

test.describe("on a touch screen, which has no hover", () => {
  test.use({ hasTouch: true, isMobile: true })

  test("the header title stays bold", async ({ page }) => {
    await page.goto("/progress")
    const title = page.locator("header a[href='/'] span").first()
    expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true)
    expect(await title.evaluate((element) => getComputedStyle(element).fontWeight)).toBe("700")
  })
})
