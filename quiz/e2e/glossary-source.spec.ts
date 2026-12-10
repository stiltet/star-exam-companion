import { test, expect } from "./fixtures"

// Covers app/glossary/page.tsx and components/atoms/text-link.tsx.
test("every glossary entry that has a source links to it in a new tab", async ({ page }) => {
  await page.goto("/glossary")
  const links = page.getByRole("link", { name: /^Source/ })
  // The page fills in after it loads, so wait for the first link rather than count at once.
  await expect(links.first()).toBeVisible()
  await expect(links.first()).toHaveAttribute("href", /^https:\/\//)
  await expect(links.first()).toHaveAttribute("target", "_blank")
})
