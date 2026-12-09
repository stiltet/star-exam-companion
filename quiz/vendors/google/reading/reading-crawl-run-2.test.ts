import assert from "node:assert/strict"
import { readFile, readdir, rm } from "node:fs/promises"
import path from "node:path"
import test, { after as afterAll } from "node:test"
import { browserMissing } from "../../../lib/browser-test.ts"
import { DOCUMENT, INTRO, PDF, REPEAT_ONE, REPEAT_TWO, SETTLED, after, before, browserClosed, runCrawl, saved, scratch } from "./crawl-run-helpers.ts"
import { startFakeSite, type FakeCard, type FakeSite } from "./fake-lesson-site.ts"

// One of the files the crawl command's tests are split into, so `node --test` runs them at the same time. The shared set-up is crawl-run-helpers.ts.

let sharedBase = ""
let sharedSite: FakeSite | undefined
afterAll(async () => {
  await sharedSite?.close()
  if (sharedBase) await rm(sharedBase, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
})

test("a crawl run with --debug also logs the addresses and the reads, still with no lesson text (set-up run)", { timeout: 240_000, skip: browserMissing }, async () => {
  sharedBase = await scratch()
  const courses: Record<string, FakeCard[]> = {
    "9001": [
      { title: "Intro bundle", kind: "bundle", text: INTRO },
      { title: "Knowledge check", kind: "bundle", text: REPEAT_ONE },
      { title: "Quiz time", quiz: true },
      { title: "Settling lesson", kind: "settle", text: SETTLED },
      { title: "Knowledge check", kind: "bundle", text: REPEAT_TWO },
    ],
    "9002": [
      { title: "Document lesson", kind: "document", text: DOCUMENT },
      { title: "PDF lesson", kind: "pdf", text: PDF },
    ],
  }
  sharedSite = await startFakeSite(courses)

  const first = await runCrawl(sharedBase, sharedSite)
  assert.equal(first.code, 0, first.out)
})

test("a crawl run with --debug also logs the addresses and the reads, still with no lesson text", { timeout: 240_000, skip: browserMissing }, async () => {
  assert.ok(sharedSite, "this test continues the set-up run before it: run the whole file, not this test alone")
  const base = sharedBase
  const site = sharedSite
  const texts = [INTRO, REPEAT_ONE, REPEAT_TWO, SETTLED, DOCUMENT, PDF]
  const run = await runCrawl(base, site, {}, ["--debug"])
  assert.equal(run.code, 0, run.out)
  const files = (await readdir(path.join(base, "logs"))).filter((name) => name.startsWith("reading-crawl-")).sort()
  const log = await readFile(path.join(base, "logs", files[files.length - 1] as string), "utf8")
  assert.match(log, /run\.start .*debug=true/)
  assert.match(log, /lesson\.goto {2}address=\S+\/course_templates\/N\/html_bundles\/N/)
  assert.match(log, /lesson\.settled /)
  assert.match(log, /lesson\.done .*outcome=same/)
  for (const text of texts) assert.equal(log.includes(text), false)
  assert.equal(/course_templates\/\d/.test(log), false, "addresses are written without their numbers")
})

test("a signed-out visitor stops the crawl with a clear message and nothing is saved", { timeout: 240_000, skip: browserMissing }, async (t) => {
  const base = await scratch()
  const site = await startFakeSite({
    "9001": [{ title: "Only lesson", kind: "bundle", text: "Synthetic lesson text that would be saved if the visitor were signed in." }],
    "9002": [{ title: "Other lesson", kind: "bundle", text: "Synthetic other lesson text that would be saved if signed in, too." }],
  })
  site.signedOut = true
  t.after(async () => {
    await site.close()
    await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  })
  const run = await runCrawl(base, site)
  assert.equal(run.code, 1, run.out)
  assert.match(run.out, /Could not tell who is signed in/)
  assert.match(run.out, /■ STOPPED at page 0 of 2: Chrome for Testing is not signed in to Google Skills/)
  assert.doesNotMatch(run.out, /FINISHED/)
  assert.equal((await saved(base, "1")).length, 0)
  assert.equal(await browserClosed(run.port), true)
})

test("a site that lists no lessons stops the crawl and says so, instead of ending silently", { timeout: 240_000, skip: browserMissing }, async (t) => {
  const base = await scratch()
  const site = await startFakeSite({ "9001": [{ title: "Only a quiz", quiz: true }], "9002": [{ title: "Only a quiz", quiz: true }] })
  t.after(async () => {
    await site.close()
    await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  })
  const run = await runCrawl(base, site)
  assert.equal(run.code, 1, run.out)
  assert.match(run.out, /✖ 1\. First Course: the site lists no lessons for it\./)
  assert.match(run.out, /■ STOPPED at page 0 of 0: the site lists no lessons/)
  assert.equal(await browserClosed(run.port), true)
})
