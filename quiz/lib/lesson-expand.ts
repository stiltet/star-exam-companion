// Runs inside a lesson's page (Playwright's frame.evaluate), so it must hold no reference to anything outside itself.
// A lesson hides text until it is asked for: an expandable shows only its title, and a tab group shows only the tab that is selected.
// Page text read from such a page lacks the hidden parts, and lists every tab title before the first tab's text. This opens every
// expandable, makes a tab group read as "title, its text" for each tab in turn, and puts a marker line after every link, so that
// the text read from the page afterwards holds everything the lesson says (owner, 26 Nov).
export type ExpandReport = { details: number; expandables: number; tabGroups: number; tabs: number; links: number }

export async function expandLessonInPage(): Promise<ExpandReport> {
  const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
  const report: ExpandReport = { details: 0, expandables: 0, tabGroups: 0, tabs: 0, links: 0 }
  const squash = (text: string | null): string => (text ?? "").replace(/\s+/g, " ").trim()
  const shown = (element: Element): boolean => {
    const box = element as HTMLElement
    return box.getClientRects().length > 0 && getComputedStyle(box).visibility !== "hidden"
  }

  // Tab groups first: each tab is selected in turn and the panel it shows is copied, because the other panels may not exist until then.
  for (const list of Array.from(document.querySelectorAll('[role="tablist"]'))) {
    const tabs = Array.from(list.querySelectorAll('[role="tab"]'))
    if (tabs.length === 0 || list.getAttribute("data-star-read") === "1") continue
    list.setAttribute("data-star-read", "1")
    const scope = list.closest("section, article, [class*=tab]") ?? list.parentElement ?? document.body
    const parts: { title: string; copy: HTMLElement | null }[] = []
    const originals = new Set<Element>()
    for (const tab of tabs) {
      ;(tab as HTMLElement).click()
      await wait(250)
      const id = tab.getAttribute("aria-controls")
      let panel: Element | null = id ? document.getElementById(id) : null
      if (!panel) panel = Array.from(scope.querySelectorAll('[role="tabpanel"]')).find((candidate) => shown(candidate)) ?? null
      if (panel) originals.add(panel)
      let copy: HTMLElement | null = null
      if (panel) {
        copy = panel.cloneNode(true) as HTMLElement
        copy.removeAttribute("hidden")
        copy.removeAttribute("id")
        copy.style.display = "block"
      }
      parts.push({ title: squash(tab.textContent), copy })
    }
    const group = document.createElement("div")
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

  for (const closed of Array.from(document.querySelectorAll("details:not([open])"))) {
    ;(closed as HTMLDetailsElement).open = true
    report.details += 1
  }

  // Expandables: a button that says it is closed. Opening one can show another inside it, so this goes round a few times.
  for (let pass = 0; pass < 4; pass += 1) {
    const closed = Array.from(document.querySelectorAll('[aria-expanded="false"]')).filter(
      (element) =>
        element.getAttribute("role") !== "tab" &&
        !element.hasAttribute("aria-haspopup") &&
        !element.closest("[data-star-read]") &&
        shown(element),
    )
    if (closed.length === 0) break
    for (const element of closed) {
      ;(element as HTMLElement).click()
      report.expandables += 1
      await wait(200)
    }
  }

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
