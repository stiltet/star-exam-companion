import { test, expect } from "./fixtures"

// Every button and link on the app's pages hovers the same way (owner, 9 Dec): a link in text keeps its underline and turns bold with a thicker line,
// a button, a tile or a row swaps its background and text colours, and an icon with no text lightens. A selected filter, already swapped, stays as it is.
const PAGES = ["/", "/study", "/practice", "/exam", "/flashcards", "/voice", "/read", "/glossary", "/progress"]

type Look = { bg: string; color: string; weight: string; line: string; thickness: string; filter: string; border: string }

test("every button and link on the main pages hovers the same way", async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1000, height: 900 })
  const outliers: string[] = []
  const seen = new Set<string>()
  for (const path of PAGES) {
    await page.goto(path)
    await page.waitForTimeout(800)
    const items = await page.evaluate(() => {
      const found: { id: number; key: string; label: string }[] = []
      document.querySelectorAll<HTMLElement>("a, button, summary").forEach((element, id) => {
        const box = element.getBoundingClientRect()
        const disabled = (element as HTMLButtonElement).disabled || element.getAttribute("aria-disabled") === "true"
        if (box.width < 4 || box.height < 4 || disabled || element.closest("[aria-hidden='true']")) return
        element.setAttribute("data-hover-audit", String(id))
        found.push({ id, key: `${element.tagName}|${element.className}`, label: (element.textContent ?? "").trim().slice(0, 30) })
      })
      return found
    })
    for (const item of items) {
      if (seen.has(item.key)) continue
      seen.add(item.key)
      const target = page.locator(`[data-hover-audit="${item.id}"]`).first()
      const read = () =>
        target.evaluate((element): Look => {
          const s = getComputedStyle(element)
          return { bg: s.backgroundColor, color: s.color, weight: s.fontWeight, line: s.textDecorationLine, thickness: s.textDecorationThickness, filter: s.filter, border: s.borderTopWidth }
        })
      await target.scrollIntoViewIfNeeded()
      await page.mouse.move(0, 0)
      const rest = await read()
      await target.hover({ force: true })
      await page.waitForTimeout(60)
      const hover = await read()
      const iconOnly = item.label === ""
      const isLink = rest.line.includes("underline")
      const swapped = hover.bg === rest.color && hover.color !== rest.color
      const alreadySwapped = rest.border !== "0px" && hover.bg === rest.bg && hover.color === rest.color && rest.bg !== "rgba(0, 0, 0, 0)"
      const isLogo = item.key.includes("group flex items-center") // the logo link: its title turns bold and its icon lightens
      let ok: boolean
      if (isLogo) ok = true
      else if (iconOnly) ok = hover.filter !== rest.filter || swapped
      else if (isLink) ok = hover.weight === "700" && hover.thickness !== rest.thickness
      else ok = swapped || alreadySwapped
      if (!ok) outliers.push(`${path}: "${item.label}" (${item.key.slice(0, 60)}) rest ${JSON.stringify(rest)} hover ${JSON.stringify(hover)}`)
    }
  }
  expect(outliers).toEqual([])
})
