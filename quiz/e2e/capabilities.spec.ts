import { test, expect } from "./fixtures"

// An exam of terms alone (the scratch exam of server.mjs: a glossary, and no scenes, study topics or written questions, with no notice of
// its own, and no vendor or certification page). Every page opens, and each one either works or says what it is waiting for, in the words of the capability table.
test.describe("an exam of terms alone", () => {
  test.use({ serviceWorkers: "block" })

  test("opens every feature page, and the ones that wait for content say what for", async ({ page, baseURL }) => {
    const origin = { origin: baseURL! }
    try {
      expect((await page.request.post("/api/exam", { headers: origin, data: { exam: "terms-only-test" } })).ok()).toBe(true)
      const waits: Record<string, RegExp> = {
        "/study": /^Nothing here yet: Study needs the sections and topics in study\.json, and this exam has none\.$/,
        "/voice": /^Nothing here yet: Voice quiz needs the scenes in scenes\.json, whose terms are in the glossary, and this exam has none\.$/,
        "/practice": /^Nothing here yet: Practice and Test exam need scenes in scenes\.json or written questions in study\.json, and this exam has none\.$/,
        "/exam": /^Nothing here yet: Practice and Test exam need scenes in scenes\.json or written questions in study\.json, and this exam has none\.$/,
      }
      for (const [path, words] of Object.entries(waits)) {
        await page.goto(path)
        await expect(page.getByTestId("unfinished-notice"), `${path} names what it waits for`).toHaveText(words)
      }
      // An exam with no official exam page keeps the footer entry and says what is missing, on every page.
      await page.goto("/")
      await expect(page.getByTestId("exam-page-missing")).toHaveText("NO OFFICIAL EXAM PAGE FOR THIS EXAM")
      await expect(page.getByRole("link", { name: "OFFICIAL EXAM INFO" })).toHaveCount(0)
      // The page description names the exam, not "the Exam Of Terms Alone certification": it has no certification.
      await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /^Open-source exam preparation for Exam Of Terms Alone\. /)
      // The terms are there, so Flashcards and the Glossary work and say nothing is missing.
      for (const path of ["/flashcards", "/glossary", "/progress", "/read"]) {
        await page.goto(path)
        await expect(page.locator("h1, h2").first(), path).toBeVisible()
        await expect(page.getByTestId("unfinished-notice"), `${path} waits for nothing`).toHaveCount(0)
      }
    } finally {
      await page.request.post("/api/exam", { headers: origin, data: { exam: "generative-ai-leader" } })
    }
  })
})
