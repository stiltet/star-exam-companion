// A captured lesson page holds the lesson and the page around it: the skip link, step numbers, icon names that a font turns into
// pictures, and the buttons of the player. Read aloud, these are noise. This removes those lines and nothing else; the crawl applies
// it before it saves, and the reader applies it to what was saved earlier, so a lesson saved before this existed reads clean too.

// Whole lines of interface text, compared without case.
const INTERFACE_LINES = new Set([
  "skip to lesson",
  "skip to content",
  "click to flip",
  "flip",
  "proprietary + confidential",
  "show feedback",
  "take again",
  "submit",
  "reset",
  "start",
  "check",
  "(opens in a new tab)",
  "touch_app",
  "play_arrow",
])

// The few icon names that are one word. Icon fonts print their name as text when the font is not drawn.
const ONE_WORD_ICONS = new Set(["add", "remove", "close", "menu", "check_circle", "arrow_forward", "arrow_back"])

export function isNoiseLine(raw: string): boolean {
  const line = raw.trim()
  if (line === "") return true
  const lower = line.toLowerCase()
  if (INTERFACE_LINES.has(lower) || ONE_WORD_ICONS.has(lower)) return true
  // A step number, a bullet, a stray full stop or closing bracket: up to three of those characters and nothing else (code braces stay).
  if (/^[\d.•·)]{1,3}$/.test(line)) return true
  // A single letter, such as the A, B, C of a quiz option.
  if (/^\p{L}$/u.test(line)) return true
  // An icon name: lower case words joined by underscores.
  if (/^[a-z]+(?:_[a-z]+)+$/.test(line)) return true
  // A progress label such as "0% COMPLETE".
  if (/^\d{1,3}%\s+complete$/i.test(line)) return true
  return false
}

// A link in the middle of a sentence is captured as a line break, so the rest of the sentence arrives as its own line that starts with
// the punctuation that follows the link (". While it works…"). That line belongs to the line before it. ".NET" and "...", which are
// not that, stay apart.
const CONTINUES_PREVIOUS_LINE = /^[.,;:!?)](?=\s|$)/

// The capture puts this after the words of every link, in the same line, so Read Aloud says "Link" there as a clip of its own, with a pause
// before and after it. The words of a link never start a paragraph of their own.
export const LINK_MARKER = "- LINK -"
const TRAILING_MARKER = /\s*- LINKS? -[.,;:!?)]*\s*$/

// Google adds "(opens in a new tab)" for screen readers after a link that opens one. It is not part of the lesson. The closing bracket is
// what marks it, so a sentence that says a page opens in a new tab stays. Spaces here include the non-breaking and zero-width ones that
// pages use between words. Only spaces on the same line go before it, so the line before is never joined to the line after.
const OPENS_IN_NEW = /[^\S\r\n]*(?:[([][\s\u200b-\u200d]*)?opens?[\s\u200b-\u200d]+in[\s\u200b-\u200d]+(?:a[\s\u200b-\u200d]+)?new[\s\u200b-\u200d]+(?:tab|page|window)[\s\u200b-\u200d]*[)\]]/gi

// A web address is never shown or read out (owner, 27 Nov): a run of them, with or without the capture's marker after each, becomes one
// marker, "- LINK -" for one address and "- LINKS -" for several. Punctuation after the address stays after the marker.
const ADDRESS = String.raw`https?:\/\/\S*[^\s.,;:!?)]`
const ADDRESS_RUN = new RegExp(String.raw`${ADDRESS}(?:\s+(?:- LINKS? -\s+)?${ADDRESS})*(?:\s*- LINKS? -)?`, "g")
function markAddresses(text: string): string {
  return text.replace(ADDRESS_RUN, (run) => ((run.match(/https?:\/\//g) ?? []).length > 1 ? "- LINKS -" : "- LINK -"))
}

export function cleanLessonText(text: string): string {
  const lines: string[] = []
  // A line that is only the marker, or starts with it, belongs to the line before it (the words of the link): older captures put a line
  // break there. When the line before was dropped as interface text, the marker goes with it.
  let droppedBefore = false
  for (const raw of markAddresses(text.replace(OPENS_IN_NEW, "")).split(/\r?\n/)) {
    const line = raw.trimEnd()
    const previous = lines.length - 1
    if (/^- LINKS? -/.test(raw.trim())) {
      if (!droppedBefore && previous >= 0) lines[previous] = `${lines[previous]!.trimEnd()} ${line.trimStart()}`
      continue
    }
    // A skip link or an icon that is a link is still interface text with the marker after it.
    const noise = isNoiseLine(raw.replace(TRAILING_MARKER, ""))
    // A blank line between a line and its marker (the page text has them between blocks) says nothing about the line before it.
    if (raw.trim() !== "") droppedBefore = noise
    if (noise) continue
    if (previous >= 0 && CONTINUES_PREVIOUS_LINE.test(line.trimStart())) lines[previous] = `${lines[previous]!.trimEnd()}${line.trimStart()}`
    else lines.push(line)
  }
  return lines.join("\n").trim()
}

// The knowledge check at the end of a lesson (its question and answers, up to the Key takeaway that may follow) is done on Google, so it is
// not read: Read Aloud gives the lesson a button for it instead (owner, 27 Nov). before and after are the lesson's lines on either side.
export function splitKnowledgeCheck(text: string): { before: string; after: string } | null {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex((line) => /^knowledge check$/i.test(line.trim()))
  if (start < 0) return null
  const rest = lines.findIndex((line, index) => index > start && /^key takeaway$/i.test(line.trim()))
  return { before: lines.slice(0, start).join("\n").trim(), after: rest < 0 ? "" : lines.slice(rest).join("\n").trim() }
}
