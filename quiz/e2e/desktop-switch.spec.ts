import { test, expect } from "./fixtures"

// Covers components/exam-switcher.tsx, components/reset-progress.tsx, components/theme-toggle.tsx and components/atoms/select.tsx through the Progress page.
// Switch exam is the same on every device: a button that opens a window with the dropdown. The viewport is set in each test.

for (const [name, width, height] of [["a desktop", 1280, 800], ["a phone", 375, 844]] as const) {
  test(`progress on ${name}: Switch exam sits on the row of Reset progress, both are one atom, and the dropdown is in the window it opens`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto("/progress")
    // No dropdown on the page itself: it is in the window.
    await expect(page.getByLabel("Exam", { exact: true })).toHaveCount(0)
    const reset = page.getByRole("button", { name: "Reset progress" })
    const opener = page.getByRole("button", { name: "Switch exam", exact: true })
    const [resetBox, openerBox] = [await reset.boundingBox(), await opener.boundingBox()]
    expect(resetBox && openerBox).toBeTruthy()
    // One row, the same height, the opener to the right of Reset progress.
    expect(Math.abs(resetBox!.y - openerBox!.y)).toBeLessThan(1)
    expect(Math.abs(resetBox!.height - openerBox!.height)).toBeLessThan(1)
    expect(openerBox!.x).toBeGreaterThan(resetBox!.x + resetBox!.width)
    // The row of quick actions above and the footer's Theme button are the same atom: one look, one hover, one cursor.
    const classOf = (locator: typeof reset) => locator.evaluate((element) => element.className)
    const openerClass = await classOf(opener)
    expect(await classOf(reset)).toBe(openerClass)
    expect(await classOf(page.getByRole("link", { name: /^PRACTICE QUESTIONS/ }))).toBe(openerClass)
    expect(await classOf(page.getByRole("button", { name: /^Theme:/ }))).toBe(openerClass)
    await opener.click()
    const dialog = page.getByRole("dialog")
    const pick = dialog.getByLabel("Exam", { exact: true })
    await expect(pick).toHaveValue("generative-ai-leader")
    // Switch exam in the window is always a pressable button (the pointer shows); with the exam in use picked it only closes the window.
    const confirm = dialog.getByRole("button", { name: "Switch exam", exact: true })
    await expect(confirm).toBeEnabled()
    expect(await confirm.evaluate((element) => getComputedStyle(element).cursor)).toBe("pointer")
    await confirm.click()
    await expect(dialog).toBeHidden()
    await opener.click()
    await pick.selectOption("agentic-architect")
    // The dropdown draws its own chevron, so its text keeps 2.5 rem (40 px) clear of the right border.
    expect(await pick.evaluate((element) => parseFloat(getComputedStyle(element).paddingRight))).toBeGreaterThanOrEqual(40)
    // Cancel closes the window, and the next opening starts again from the exam in use.
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await expect(dialog).toBeHidden()
    await opener.click()
    await expect(pick).toHaveValue("generative-ai-leader")
  })
}

test("progress on a desktop: the switch message is on the row of the buttons, centred on them", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  // A refused switch still shows a message, and it leaves the exam in use alone.
  await page.route("**/api/exam", (route) => route.fulfill({ json: { ok: false } }))
  await page.goto("/progress")
  const opener = page.getByRole("button", { name: "Switch exam", exact: true })
  await opener.click()
  await page.getByRole("dialog").getByLabel("Exam", { exact: true }).selectOption("agentic-architect")
  await page.getByRole("dialog").getByRole("button", { name: "Switch exam", exact: true }).click()
  const message = page.getByRole("status").filter({ hasText: "was not switched" })
  await expect(message).toBeVisible()
  const [openerBox, messageBox] = [await opener.boundingBox(), await message.boundingBox()]
  expect(openerBox && messageBox).toBeTruthy()
  // Beside the button, not under it, and centred on it.
  expect(messageBox!.x).toBeGreaterThan(openerBox!.x + openerBox!.width)
  expect(Math.abs(messageBox!.y + messageBox!.height / 2 - (openerBox!.y + openerBox!.height / 2))).toBeLessThan(2)
  // Right-aligned, in the page's full-strength text colour (the same as the buttons' words), so it is easy to see.
  const style = (locator: typeof message) => locator.evaluate((element) => ({ align: getComputedStyle(element).textAlign, color: getComputedStyle(element).color }))
  const [messageStyle, openerStyle] = [await style(message), await style(opener)]
  expect(messageStyle.align).toBe("right")
  expect(messageStyle.color).toBe(openerStyle.color)
  const table = await page.getByRole("row", { name: /Package/ }).boundingBox()
  expect(messageBox!.x + messageBox!.width).toBeGreaterThan(table!.x + table!.width - 4)
})

test("progress on a phone: the switch message is under the buttons and as wide as the table", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.route("**/api/exam", (route) => route.fulfill({ json: { ok: false } }))
  await page.goto("/progress")
  const opener = page.getByRole("button", { name: "Switch exam", exact: true })
  await opener.click()
  await page.getByRole("dialog").getByLabel("Exam", { exact: true }).selectOption("agentic-architect")
  await page.getByRole("dialog").getByRole("button", { name: "Switch exam", exact: true }).click()
  const message = page.getByRole("status").filter({ hasText: "was not switched" })
  await expect(message).toBeVisible()
  const [openerBox, messageBox, table] = [await opener.boundingBox(), await message.boundingBox(), await page.getByRole("row", { name: /Package/ }).boundingBox()]
  expect(messageBox!.y).toBeGreaterThan(openerBox!.y + openerBox!.height)
  // The table's width: the same left and right edges, give or take its own 2 px border.
  expect(Math.abs(messageBox!.x - table!.x)).toBeLessThanOrEqual(2)
  expect(Math.abs(messageBox!.x + messageBox!.width - (table!.x + table!.width))).toBeLessThanOrEqual(2)
  // Left-aligned, like the other text on a phone.
  expect(await message.evaluate((element) => getComputedStyle(element).textAlign)).toBe("left")
})

test("progress on a desktop: the footer follows the last line closely, while other pages keep their room above it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const gapAboveFooter = () => page.evaluate(() => {
    const main = document.querySelector("main")!.getBoundingClientRect()
    const footer = document.querySelector("footer")!.getBoundingClientRect()
    return footer.top - main.bottom
  })
  await page.goto("/progress")
  await page.getByRole("button", { name: "Reset progress" }).waitFor()
  // Progress is taller than the window, so the footer is not pushed down: no margin, and 24 px inside the page.
  expect(await gapAboveFooter()).toBeLessThan(1)
  const note = page.getByText(/^Your progress is saved on the Mac/)
  const [noteBox, footerBox] = [await note.boundingBox(), await page.locator("footer").boundingBox()]
  expect(footerBox!.y - (noteBox!.y + noteBox!.height)).toBeLessThan(40)
  // Another page keeps the footer's 4 rem of margin.
  await page.goto("/glossary")
  await expect(page.locator("footer")).toBeVisible()
  expect(await gapAboveFooter()).toBeGreaterThanOrEqual(60)
})
