// Pure parts of `pnpm progress:fetch` (every exam on the server, none named here): turn the learning path page's activity cards into the progress file, and decide whether the
// signed-in account may be read at all. No browser, no network, no file access here, so every rule is a plain Node test.
//
// What the page gives (read from the signed-in page's structure, never its lessons): each activity is a `ql-activity-card` element whose
// data sit as attributes on the element itself: `name` (the exact title), `type` ("course" or "lab"), `completed` (present, with no
// value, when the done tick shows) and `progress` (a fraction from 0 to 1, present when a course is started and not finished).

export type RawCard = { name: string; type: string; completed: boolean; progress: string | null }

export type Activity = { name: string; kind: "course" | "lab"; percent: number; done: boolean }

export type ProgressFile = { fetchedAt: string; exam: string; path: number; account: "real"; activities: Activity[] }

export class CardsProblem extends Error {}

// The cards out of saved page HTML (the test fixture). Only the opening tags are read; nothing else in the page matters.
export function cardsFromHtml(html: string): RawCard[] {
  const cards: RawCard[] = []
  for (const tag of html.matchAll(/<ql-activity-card\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi)) {
    const attributes = new Map<string, string>()
    for (const found of (tag[1] ?? "").matchAll(/([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
      attributes.set((found[1] as string).toLowerCase(), decodeEntities(found[2] ?? found[3] ?? found[4] ?? ""))
    }
    cards.push({
      name: attributes.get("name") ?? "",
      type: attributes.get("type") ?? "",
      completed: attributes.has("completed"),
      progress: attributes.has("progress") ? (attributes.get("progress") as string) : null,
    })
  }
  return cards
}

function decodeEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
}

// One card to one activity. A card that is not a course or a lab (any other kind of card) is left out, and counted by the caller.
// done is the tick, or a bar of exactly 1. A finished card has no bar, so it reads 100. A card with neither tick nor bar is 0. A bar
// below 1 reads at most 99 (a bar of 0.996 is not finished), and a tick together with a bar below 1 is a disagreement the page should
// never show: stop rather than choose. A name the page lists twice is kept, in order, and returned in `duplicates` so the run reports it.
export function toActivities(cards: RawCard[]): { activities: Activity[]; skipped: number; duplicates: string[] } {
  const activities: Activity[] = []
  const seen = new Set<string>()
  const duplicates: string[] = []
  let skipped = 0
  for (const card of cards) {
    if (card.type !== "course" && card.type !== "lab") {
      skipped += 1
      continue
    }
    if (card.name.trim().length === 0) throw new CardsProblem("A card has no name.")
    let percent = 0
    let full = false
    if (card.progress !== null) {
      const fraction = Number(card.progress)
      if (!/^\d(\.\d+)?$/.test(card.progress) || fraction > 1) {
        throw new CardsProblem(`The card "${card.name}" has a progress value that is not between 0 and 1.`)
      }
      full = fraction === 1
      percent = full ? 100 : Math.min(Math.round(fraction * 100), 99)
    }
    if (card.completed) {
      if (card.progress !== null && !full) throw new CardsProblem(`The card "${card.name}" shows a done tick and a bar below 100.`)
      percent = 100
    }
    if (seen.has(card.name)) duplicates.push(card.name)
    seen.add(card.name)
    activities.push({ name: card.name, kind: card.type, percent, done: card.completed || full })
  }
  if (activities.length === 0) throw new CardsProblem("The page shows no course or lab cards.")
  return { activities, skipped, duplicates }
}

// The grid and the list view must tell the same story: same activities, same order, same numbers.
export function viewsDisagree(grid: Activity[], list: Activity[]): string | null {
  if (grid.length !== list.length) return `The grid shows ${grid.length} activities and the list ${list.length}.`
  for (let index = 0; index < grid.length; index += 1) {
    const a = grid[index] as Activity
    const b = list[index] as Activity
    if (a.name !== b.name || a.kind !== b.kind || a.percent !== b.percent || a.done !== b.done) {
      return `Activity ${index + 1} differs between the grid and the list.`
    }
  }
  return null
}

// The account rule. Null means the signed-in account is the wanted one and the learning path page may be opened. Anything else is the
// one-line reason to stop with. Neither address is ever put in the reason.
export function accountRefusal(wanted: string | undefined, signedIn: string | null): string | null {
  const expected = (wanted ?? "").trim().toLowerCase()
  if (expected.length === 0) return "PROGRESS_GOOGLE_ACCOUNT is not set. Set it in your shell to your real Google address (never in a file in the repository)."
  if (signedIn === null) return "Could not confirm which account is signed in. Run pnpm progress:login, sign in, close the window and run this again."
  if (signedIn.trim().toLowerCase() !== expected) return "The signed-in account is not PROGRESS_GOOGLE_ACCOUNT. Run pnpm progress:login, sign in with that account, close the window and run this again."
  return null
}

// One exam's file. The exam is the pack id and the path number comes from that pack's learning path; neither is fixed in the code.
export function buildProgressFile(exam: string, path: number, activities: Activity[], now: Date): ProgressFile {
  return { fetchedAt: now.toISOString(), exam, path, account: "real", activities }
}
