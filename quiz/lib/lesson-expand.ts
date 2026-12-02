// Runs inside a lesson's page (Playwright's frame.evaluate), so it must hold no reference to anything outside itself.
// A lesson hides text until it is asked for: an expandable shows only its title, and a tab group shows only the tab that is selected.
// Page text read from such a page lacks the hidden parts, and lists every tab title before the first tab's text. This opens every
// expandable, makes a tab group read as "title, its text" for each tab in turn, and puts a marker line after every link, so that
// the text read from the page afterwards holds everything the lesson says (owner, 26 Nov).
export type ExpandReport = { details: number; expandables: number; tabGroups: number; tabs: number; links: number }

// maxExpandables caps the clicks on expandables in one lesson; the crawl passes nothing and gets 200 (a test passes a small number).
export async function expandLessonInPage(maxExpandables?: number | void): Promise<ExpandReport> {
  const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
  const report: ExpandReport = { details: 0, expandables: 0, tabGroups: 0, tabs: 0, links: 0 }
  const squash = (text: string | null): string => (text ?? "").replace(/\s+/g, " ").trim()
  const shown = (element: Element): boolean => {
    const box = element as HTMLElement
    return box.getClientRects().length > 0 && getComputedStyle(box).visibility !== "hidden"
  }

  const MAX_EXPANDABLES = typeof maxExpandables === "number" ? maxExpandables : 200
  // An expandable the reader has already clicked is never clicked again, so the loops below end on their own.
  const clicked = new WeakSet<Element>()
  const closedControls = (root: ParentNode): Element[] =>
    Array.from(root.querySelectorAll('[aria-expanded="false"]')).filter(
      (element) =>
        element.getAttribute("role") !== "tab" &&
        !element.hasAttribute("aria-haspopup") &&
        !element.closest("[data-star-read]") &&
        !clicked.has(element) &&
        shown(element),
    )
  // A copy of an element's content that stays in the page when the page hides the original again (an accordion that opens one panel at
  // a time, a tab that is left). Its ids go, so the page's own scripts keep finding the original.
  const keepCopy = (original: Element): HTMLElement => {
    const copy = original.cloneNode(true) as HTMLElement
    copy.removeAttribute("hidden")
    copy.removeAttribute("id")
    copy.style.display = "block"
    copy.setAttribute("data-star-read", "1")
    return copy
  }

  // Everything closed inside root is opened until nothing closed is left (opening one can show another inside it, to any depth). Each
  // expandable's panel is copied as soon as it is open, since a page that shows one panel at a time closes it when the next one opens.
  const openIn = async (root: ParentNode): Promise<void> => {
    for (const closed of Array.from(root.querySelectorAll("details:not([open])"))) {
      ;(closed as HTMLDetailsElement).open = true
      report.details += 1
    }
    for (;;) {
      // A page whose click puts a new closed control in place each time (a tree that loads its children, a button that renders itself
      // again) would never run out, so the clicks of one lesson are capped. No real lesson has this many expandables.
      if (report.expandables >= MAX_EXPANDABLES) break
      const next = closedControls(root)[0]
      if (!next) break
      clicked.add(next)
      ;(next as HTMLElement).click()
      report.expandables += 1
      await wait(200)
      const id = next.getAttribute("aria-controls")
      const body = id ? document.getElementById(id) : null
      if (!body || body.contains(next) || !shown(body)) continue
      await openIn(body)
      body.after(keepCopy(body))
      body.style.display = "none"
    }
  }

  // The panel a tab shows, once it is shown and its text has stopped changing (a panel can fill in after the click).
  const panelOf = async (tab: Element, scope: Element): Promise<Element | null> => {
    const id = tab.getAttribute("aria-controls")
    let last = -1
    let panel: Element | null = null
    for (let waited = 0; waited < 5000; waited += 100) {
      await wait(100)
      panel = id ? document.getElementById(id) : Array.from(scope.querySelectorAll('[role="tabpanel"]')).find((candidate) => shown(candidate)) ?? null
      const length = panel ? squash(panel.textContent).length : 0
      const selected = tab.getAttribute("aria-selected") !== "false"
      const visible = panel !== null && !panel.hasAttribute("hidden") && panel.getAttribute("aria-hidden") !== "true" && shown(panel)
      if (panel && selected && visible && length > 0 && length === last && waited >= 200) return panel
      last = length
    }
    return panel
  }

  // A tab group: each of its own tabs is selected in turn and the panel it shows is copied, because the other panels may not exist
  // until then. What is closed inside a panel is opened, and a tab group inside it is read, before the panel is copied.
  const readTabGroup = async (list: Element, within: Element | null): Promise<void> => {
    const tabs = Array.from(list.querySelectorAll('[role="tab"]')).filter((tab) => tab.closest('[role="tablist"]') === list)
    if (tabs.length === 0 || list.getAttribute("data-star-read") === "1") return
    list.setAttribute("data-star-read", "1")
    const scope = within ?? list.closest("section, article, [class*=tab]") ?? list.parentElement ?? document.body
    const parts: { title: string; copy: HTMLElement | null }[] = []
    const originals = new Set<Element>()
    for (const tab of tabs) {
      ;(tab as HTMLElement).click()
      const panel = await panelOf(tab, scope)
      let copy: HTMLElement | null = null
      if (panel) {
        originals.add(panel)
        await openIn(panel)
        for (const inner of Array.from(panel.querySelectorAll('[role="tablist"]'))) await readTabGroup(inner, panel)
        copy = keepCopy(panel)
      }
      parts.push({ title: squash(tab.textContent), copy })
    }
    const group = document.createElement("div")
    group.setAttribute("data-star-read", "1")
    for (const part of parts) {
      const heading = document.createElement("div")
      heading.textContent = part.title
      group.append(heading)
      if (part.copy) group.append(part.copy)
    }
    for (const panel of scope.querySelectorAll('[role="tabpanel"]')) originals.add(panel)
    list.before(group)
    ;(list as HTMLElement).style.display = "none"
    for (const panel of originals) (panel as HTMLElement).style.display = "none"
    report.tabGroups += 1
    report.tabs += tabs.length
  }
  const readTopTabGroups = async (): Promise<void> => {
    for (const list of Array.from(document.querySelectorAll('[role="tablist"]'))) {
      if (!list.closest('[role="tabpanel"]')) await readTabGroup(list, null)
    }
  }

  // Tab groups first, then everything closed, then the tab groups that the opening showed.
  await readTopTabGroups()
  await openIn(document)
  await readTopTabGroups()

  // Every link with words stays inside its sentence: its words are made inline, and a parent that is a flex or grid row (which puts each
  // child on a line of its own in the page text) becomes a block. The marker follows the link's words in the same line.
  for (const link of Array.from(document.querySelectorAll("a[href]"))) {
    if (squash(link.textContent) === "" || link.getAttribute("data-star-link") === "1") continue
    link.setAttribute("data-star-link", "1")
    // Google hides "(opens in a new tab)" inside the link for screen readers; the page text puts a line break before it, which would
    // split the sentence at the link. It is not part of the lesson, so it goes.
    for (const hidden of Array.from(link.querySelectorAll("*"))) if (/^\s*[([]?\s*opens?\s+in\s+a\s+new\s+(tab|page|window)/i.test(hidden.textContent ?? "")) hidden.remove()
    // A link whose words are its own web address needs no marker: Read Aloud says an address as "Link".
    if (/^https?:\/\//i.test(squash(link.textContent))) continue
    ;(link as HTMLElement).style.display = "inline"
    for (const inside of Array.from(link.querySelectorAll("*"))) {
      if (getComputedStyle(inside).display.startsWith("block") || getComputedStyle(inside).display.includes("flex")) (inside as HTMLElement).style.display = "inline"
    }
    const parent = link.parentElement
    if (parent && /flex|grid/.test(getComputedStyle(parent).display)) parent.style.display = "block"
    const marker = document.createElement("span")
    // A space after it unless what follows already starts with a space or a mark (the full stop after a link stays against the marker).
    const next = link.nextSibling?.textContent ?? ""
    marker.textContent = next === "" || /^[\s.,;:!?)]/.test(next) ? " - LINK -" : " - LINK - "
    link.after(marker)
    report.links += 1
  }
  await wait(300)
  return report
}
