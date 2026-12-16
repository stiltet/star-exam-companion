import { test, expect } from "./fixtures"

// Covers app/globals.css: a button, such as the header's status icon, shows the pointer like a link does.
test("the status icon in the header shows the pointer, like a link", async ({ page }) => {
  await page.goto("/progress")
  const icon = page.locator("header button[aria-controls='saving-panel']")
  expect(await icon.evaluate((element) => getComputedStyle(element).cursor)).toBe("pointer")
})
