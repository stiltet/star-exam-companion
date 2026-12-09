// Pure parts of `pnpm progress:fetch` (every exam on the server, none named here): turn the learning path page's activity cards into the progress file, and decide whether the
// signed-in account may be read at all. No browser, no network, no file access here, so every rule is a plain Node test.
//
// What the page gives (read from the signed-in page's structure, never its lessons): each activity is a `ql-activity-card` element whose
// data sit as attributes on the element itself: `name` (the exact title), `type` ("course" or "lab"), `completed` (present, with no
// value, when the done tick shows) and `progress` (a fraction from 0 to 1, present when a course is started and not finished).

// `path` is the card's own link, read only on a course page, where a completed quiz's link is how its score page is found.
export type RawCard = { name: string; type: string; completed: boolean; progress: string | null; path?: string | null }

// One thing inside a course, read from the course's own page: a lesson, a video, a lab or the quiz. `kind` is the page's own type word.
// A completed quiz also carries its score, a percent read from the quiz page.
export type Unit = { name: string; kind: string; done: boolean; score?: number }

export type Activity = { name: string; kind: "course" | "lab"; percent: number; done: boolean; units: Unit[] }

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
    activities.push({ name: card.name, kind: card.type, percent, done: card.completed || full, units: [] })
  }
  if (activities.length === 0) throw new CardsProblem("The page shows no course or lab cards.")
  return { activities, skipped, duplicates }
}

// The course page's cards, one unit each, in the page's order. Every kind of card counts (lesson, video, lab, quiz): a course page lists
// exactly the things the learner works through. A page with no cards, or a card with no name, is a problem: the exam stops and writes nothing.
export function toUnits(cards: RawCard[]): Unit[] {
  if (cards.length === 0) throw new CardsProblem("The course page shows no units.")
  return cards.map((card) => {
    if (card.name.trim().length === 0) throw new CardsProblem("A unit on a course page has no name.")
    return { name: card.name, kind: card.type, done: card.completed }
  })
}

// The completed quizzes of one course page, by their place in its units: the address on the card (a course session's quiz page) and the
// address that page lands on, which sits under the course's own page. Both are exact pathnames for the guard, and no other quiz page is
// ever opened. A completed quiz whose card has no readable address is a problem: its score would silently be missing.
export type QuizTarget = { unit: number; open: string; landing: string }
export function quizTargets(cards: RawCard[], pathNumber: number, courseId: number): QuizTarget[] {
  const targets: QuizTarget[] = []
  cards.forEach((card, unit) => {
    if (card.type !== "quiz" || !card.completed) return
    let pathname = ""
    try {
      pathname = new URL(card.path ?? "", "https://site.invalid").pathname
    } catch {
      // An address that cannot be read matches nothing below, so the quiz is reported as having none.
      pathname = ""
    }
    const match = /^\/paths\/(\d+)\/course_sessions\/\d+\/quizzes\/(\d+)$/.exec(pathname)
    if (!match || Number(match[1]) !== pathNumber) throw new CardsProblem(`The completed quiz "${card.name}" has no readable page address; nothing written.`)
    targets.push({ unit, open: pathname, landing: `/paths/${pathNumber}/course_templates/${courseId}/quizzes/${match[2]}` })
  })
  return targets
}

// The score text of a quiz page, such as "Your score : 100 %". Only a whole percent from 0 to 100 counts.
export function scoreFromText(text: string): number {
  const match = /(?<!\d)(\d{1,3})\s*%/.exec(text)
  const score = match ? Number(match[1]) : NaN
  if (!Number.isInteger(score) || score > 100) throw new CardsProblem("A quiz page's score could not be read; nothing written.")
  return score
}

// The courses of a learning path page, from the page's own structured data (its JSON-LD blocks): a course's name and its address, which
// is `https://<site>/course_templates/<id>`. A course page is opened only from an address read here, never from a lesson link. Only
// addresses on the site itself count. The result maps a course name to its id; a name given twice with different ids is a problem.
export function courseIds(blocks: unknown[], siteHost: string): Map<string, number> {
  const found = new Map<string, number>()
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(walk)
      return
    }
    if (value === null || typeof value !== "object") return
    const record = value as Record<string, unknown>
    if (typeof record.name === "string" && typeof record.url === "string") {
      let url: URL | null = null
      try {
        url = new URL(record.url)
      } catch {
        // Not an address: it names no course page, so it is left out like any other structured data that is not a course.
        url = null
      }
      const match = url !== null && url.host === siteHost ? /^\/course_templates\/(\d+)\/?$/.exec(url.pathname) : null
      if (match) {
        const id = Number(match[1])
        const earlier = found.get(record.name)
        if (earlier !== undefined && earlier !== id) throw new CardsProblem(`The course "${record.name}" has two different addresses on the path page.`)
        found.set(record.name, id)
      }
    }
    Object.values(record).forEach(walk)
  }
  blocks.forEach(walk)
  return found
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

// The sign-in rule. The progress profile is its own and only ever holds the account chosen in pnpm progress:login, so no address is named
// in advance. Null means someone is signed in and the learning path page may be opened. Anything else is the one-line reason to stop with.
// The address is never put in the reason.
export function accountRefusal(signedIn: string | null): string | null {
  if (signedIn === null) return "Could not confirm that an account is signed in. Run pnpm progress:login, sign in, close the window and run this again."
  return null
}

// One exam's file. The exam is the exam id and the path number comes from that exam's learning path; neither is fixed in the code.
export function buildProgressFile(exam: string, path: number, activities: Activity[], now: Date): ProgressFile {
  return { fetchedAt: now.toISOString(), exam, path, account: "real", activities }
}
