import assert from "node:assert/strict"
import { chromium } from "@playwright/test"
import { browserTest as test } from "./browser-test.ts"
import { expandLessonInPage } from "./lesson-expand.ts"
import { cleanLessonText } from "./lesson-text.ts"

// Made-up lesson pages, read in the real Chromium the way the crawl reads one.
const TABS = `
<p>Click each tab to learn more.</p>
<div role="tablist">
  <button role="tab" id="t1" aria-controls="p1" aria-selected="true">FIRST TAB</button>
  <button role="tab" id="t2" aria-controls="p2" aria-selected="false">SECOND TAB</button>
</div>
<div role="tabpanel" id="p1"><p>Alpha text of the first tab.</p><p>See <a href="https://example.test/a">the made-up guide</a> (opens in a new tab).</p></div>
<div role="tabpanel" id="p2" hidden><p>Beta text of the second tab.</p></div>
<script>
  for (const tab of document.querySelectorAll('[role=tab]')) tab.addEventListener('click', () => {
    for (const other of document.querySelectorAll('[role=tab]')) other.setAttribute('aria-selected', String(other === tab))
    for (const panel of document.querySelectorAll('[role=tabpanel]')) panel.hidden = panel.id !== tab.getAttribute('aria-controls')
  })
</script>`

const EXPANDABLES = `
<button id="s1" aria-expanded="false" aria-controls="b1">Step 1: Gather</button>
<div id="b1" hidden><p>Gather the made-up things first.</p><button id="s2" aria-expanded="false" aria-controls="b2">Inner step</button><div id="b2" hidden>Inner made-up text.</div></div>
<details><summary>More</summary>Details made-up text.</details>
<script>
  for (const button of document.querySelectorAll('button[aria-expanded]')) button.addEventListener('click', () => {
    button.setAttribute('aria-expanded', 'true')
    document.getElementById(button.getAttribute('aria-controls')).hidden = false
  })
</script>`

async function read(html: string): Promise<string> {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.setContent(`<body>${html}</body>`)
    await page.evaluate(expandLessonInPage)
    return cleanLessonText(await page.evaluate(() => document.body.innerText))
  } finally {
    await browser.close()
  }
}

test("every tab is read in turn, each title just before its own text", { timeout: 60_000 }, async () => {
  const text = await read(TABS)
  assert.equal(text, ["Click each tab to learn more.", "FIRST TAB", "Alpha text of the first tab.", "See the made-up guide - LINK -.", "SECOND TAB", "Beta text of the second tab."].join("\n"))
})

test("closed expandables, nested ones and details are opened and read", { timeout: 60_000 }, async () => {
  const text = await read(EXPANDABLES)
  for (const line of ["Step 1: Gather", "Gather the made-up things first.", "Inner step", "Inner made-up text.", "Details made-up text."]) assert.ok(text.includes(line), `${line} in ${text}`)
})

test("a link in the middle of a sentence does not start a paragraph, even in a flex row or as a block", { timeout: 60_000 }, async () => {
  const text = await read(
    `<div style="display:flex">See <a href="https://example.test/x" style="display:block">the made-up page</a> for more.</div><p>Next <a href="https://example.test/y"><span style="display:block">block link</span></a> end.</p>`,
  )
  assert.equal(text, "See the made-up page - LINK - for more.\nNext block link - LINK - end.")
})

// Google's real markup: the link holds a hidden "(opens in a new tab)" that the page text breaks a line before.
test("the hidden opens-in-a-new-tab note inside a link neither splits the sentence nor stays", { timeout: 60_000 }, async () => {
  const hidden = `<style>.visually-hidden-always{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}</style>`
  const text = await read(
    `${hidden}<p><a href="https://example.test/a">Register and select<span class="visually-hidden-always">(opens in a new tab)</span></a> whether to sit it remotely.</p><p>Review exam <a href="https://example.test/b">terms<span class="visually-hidden-always">(opens in a new tab)</span></a> and <a href="https://example.test/c">data policies&nbsp;(opens&nbsp;in&nbsp;a&nbsp;new&nbsp;tab)<span class="visually-hidden-always">(opens in a new tab)</span></a>.</p>`,
  )
  assert.equal(text, "Register and select - LINK - whether to sit it remotely.\nReview exam terms - LINK - and data policies - LINK -.")
})

test("links whose words are their own web addresses read as one - LINKS -", { timeout: 60_000 }, async () => {
  const text = await read(`<p>Add the page:</p><p><a href="https://example.test/one">https://example.test/one</a></p><p><a href="https://example.test/two">https://example.test/two</a></p>`)
  assert.equal(text, "Add the page: - LINKS -")
})
