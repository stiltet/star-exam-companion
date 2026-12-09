import assert from "node:assert/strict"
import { chromium } from "@playwright/test"
import { browserTest as test } from "../../../lib/browser-test.ts"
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

// Sourcery's review of PR 15 (2 Dec): the cases the first version of the reader missed.
const generic = (id: string, label: string, hidden = true) =>
  `<button id="${id}" aria-expanded="false" aria-controls="${id}-body">${label}</button><div id="${id}-body" ${hidden ? "hidden" : ""}>`

test("expandables nested more than four levels deep are all opened and read", { timeout: 60_000 }, async () => {
  const levels = 7
  let html = ""
  for (let level = 1; level <= levels; level += 1) html += `${generic(`n${level}`, `Level ${level} title`)}<p>Level ${level} text.</p>`
  html += "</div>".repeat(levels)
  const script = `<script>for (const b of document.querySelectorAll('button[aria-expanded]')) b.addEventListener('click', () => { b.setAttribute('aria-expanded','true'); document.getElementById(b.getAttribute('aria-controls')).hidden = false })</script>`
  const text = await read(html + script)
  for (let level = 1; level <= levels; level += 1) assert.ok(text.includes(`Level ${level} text.`), `level ${level} in ${text}`)
})

test("a tab group inside another tab's panel is read once, with every nested tab", { timeout: 60_000 }, async () => {
  const html = `
<div role="tablist" id="outer"><button role="tab" id="o1" aria-controls="op1" aria-selected="true">OUTER ONE</button><button role="tab" id="o2" aria-controls="op2" aria-selected="false">OUTER TWO</button></div>
<div role="tabpanel" id="op1"><p>Outer one text.</p>
  <div role="tablist"><button role="tab" id="i1" aria-controls="ip1" aria-selected="true">INNER A</button><button role="tab" id="i2" aria-controls="ip2" aria-selected="false">INNER B</button></div>
  <div role="tabpanel" id="ip1"><p>Inner A text.</p></div><div role="tabpanel" id="ip2" hidden><p>Inner B text.</p></div></div>
<div role="tabpanel" id="op2" hidden><p>Outer two text.</p></div>
<script>
  for (const tab of document.querySelectorAll('[role=tab]')) tab.addEventListener('click', () => {
    const list = tab.closest('[role=tablist]')
    for (const other of list.querySelectorAll(':scope > [role=tab]')) {
      other.setAttribute('aria-selected', String(other === tab))
      document.getElementById(other.getAttribute('aria-controls')).hidden = other !== tab
    }
  })
</script>`
  const text = await read(html)
  for (const line of ["OUTER ONE", "Outer one text.", "INNER A", "Inner A text.", "INNER B", "Inner B text.", "OUTER TWO", "Outer two text."]) {
    assert.equal(text.split("\n").filter((entry) => entry === line).length, 1, `${line} exactly once in ${text}`)
  }
})

test("a tab whose panel fills in slowly is read after it has filled in", { timeout: 60_000 }, async () => {
  const html = `
<div role="tablist"><button role="tab" id="s1" aria-controls="sp1" aria-selected="true">QUICK</button><button role="tab" id="s2" aria-controls="sp2" aria-selected="false">SLOW</button></div>
<div role="tabpanel" id="sp1"><p>Quick text.</p></div><div role="tabpanel" id="sp2" hidden></div>
<script>
  document.getElementById('s2').addEventListener('click', () => {
    document.getElementById('sp1').hidden = true
    setTimeout(() => { const panel = document.getElementById('sp2'); panel.innerHTML = '<p>Slow text that arrived late.</p>'; panel.hidden = false }, 1200)
  })
</script>`
  const text = await read(html)
  assert.ok(text.includes("Slow text that arrived late."), text)
})

test("an expandable inside a tab panel that a script opens is opened before the panel is copied", { timeout: 60_000 }, async () => {
  const html = `
<div role="tablist"><button role="tab" id="e1" aria-controls="ep1" aria-selected="true">ONLY TAB</button></div>
<div role="tabpanel" id="ep1"><button id="x1" aria-expanded="false">Open the secret</button><div id="x1-body" hidden>The secret text.</div></div>
<script>document.getElementById('x1').addEventListener('click', () => { document.getElementById('x1').setAttribute('aria-expanded','true'); document.getElementById('x1-body').hidden = false })</script>`
  const text = await read(html)
  assert.ok(text.includes("The secret text."), text)
})

test("an accordion that closes the earlier panel when a later one opens still reads every panel", { timeout: 60_000 }, async () => {
  const html = `
<button id="a1" aria-expanded="false" aria-controls="a1-body">Part one</button><div id="a1-body" hidden>Part one text.</div>
<button id="a2" aria-expanded="false" aria-controls="a2-body">Part two</button><div id="a2-body" hidden>Part two text.</div>
<button id="a3" aria-expanded="false" aria-controls="a3-body">Part three</button><div id="a3-body" hidden>Part three text.</div>
<script>
  for (const b of document.querySelectorAll('button[aria-expanded]')) b.addEventListener('click', () => {
    for (const other of document.querySelectorAll('button[aria-expanded]')) {
      const open = other === b
      other.setAttribute('aria-expanded', String(open))
      document.getElementById(other.getAttribute('aria-controls')).hidden = !open
    }
  })
</script>`
  const text = await read(html)
  for (const line of ["Part one text.", "Part two text.", "Part three text."]) assert.equal(text.split("\n").filter((entry) => entry === line).length, 1, `${line} once in ${text}`)
})

test("a control that stays closed after its click is clicked once, and the reader still finishes", { timeout: 60_000 }, async () => {
  const html = `<button id="stuck" aria-expanded="false">Never opens</button><p>Plain text after it.</p><script>window.clicks = 0; document.getElementById('stuck').addEventListener('click', () => { window.clicks += 1 })</script>`
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.setContent(`<body>${html}</body>`)
    await page.evaluate(expandLessonInPage)
    assert.equal(await page.evaluate(() => (window as unknown as { clicks: number }).clicks), 1)
  } finally {
    await browser.close()
  }
})

test("a button that renders itself again on every click does not keep the reader running for ever", { timeout: 60_000 }, async () => {
  const html = `<div id="host"><button aria-expanded="false">Again</button></div>
<script>
  window.clicks = 0
  const make = () => { const b = document.createElement('button'); b.setAttribute('aria-expanded', 'false'); b.textContent = 'Again'; b.addEventListener('click', () => { window.clicks += 1; document.getElementById('host').replaceChildren(make()) }); return b }
  document.getElementById('host').replaceChildren(make())
</script>`
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.setContent(`<body>${html}</body>`)
    const report = await page.evaluate(expandLessonInPage, 5)
    assert.equal(report.expandables, 5, "stopped at the cap it was given")
    assert.equal(await page.evaluate(() => (window as unknown as { clicks: number }).clicks), 5)
  } finally {
    await browser.close()
  }
})
