// The capability table: which feature needs what content from an exam, and which kinds of item it plays. It is the one place
// that says it. The "what an exam needs" table in docs/exams.md is generated from it (a test keeps the two equal), and a feature
// page whose content is missing says what it is waiting for from the same words (lib/unfinished.ts).

// The kinds of item an exam can hold today. A scene is a voice decision (scenes.json), an mcq a written question (study.json),
// a recall item a term to say or know (glossary.yaml, asked by the Flashcards).
export const ITEM_TYPES = ["scene", "mcq", "recall"] as const
export type ItemType = (typeof ITEM_TYPES)[number]

// The content a feature can be missing (see lib/unfinished.ts).
export type Need = "questions" | "study" | "glossary" | "scenes"

export type Feature = {
  name: string
  path: string
  plays: readonly ItemType[]
  // The content it needs and the words for it, or null when it needs nothing the exam writes (Progress) or its data is not counted
  // in the notices (Read Aloud, which says what it reads on its own page).
  need: Need | null
  needs: string
}

export const FEATURES: readonly Feature[] = [
  { name: "Study", path: "/study", plays: [], need: "study", needs: "the sections and topics in `study.json`" },
  { name: "Glossary", path: "/glossary", plays: [], need: "glossary", needs: "the entries in `glossary.yaml`" },
  { name: "Flashcards", path: "/flashcards", plays: ["recall"], need: "glossary", needs: "the entries in `glossary.yaml`" },
  { name: "Voice quiz", path: "/voice", plays: ["scene"], need: "scenes", needs: "the scenes in `scenes.json`, whose terms are in the glossary" },
  { name: "Practice", path: "/practice", plays: ["scene", "mcq"], need: "questions", needs: "scenes in `scenes.json` or written questions in `study.json`" },
  { name: "Test exam", path: "/exam", plays: ["scene", "mcq"], need: "questions", needs: "scenes in `scenes.json` or written questions in `study.json`" },
  { name: "Read Aloud", path: "/read", plays: [], need: null, needs: "the courses in `reading.json`" },
  { name: "Progress", path: "/progress", plays: [], need: null, needs: "nothing" },
]

function list(names: string[]): string {
  return names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
}

// What a page says when it is waiting for content: the features that need it and what they read, in the table's words.
export function waitingFor(need: Need): string {
  const features = FEATURES.filter((feature) => feature.need === need)
  const names = list(features.map((feature) => feature.name))
  const what = features[0]?.needs.replace(/`/g, "") ?? ""
  return `Nothing here yet: ${names} ${features.length === 1 ? "needs" : "need"} ${what}, and this exam has none.`
}

export const NEEDS_TABLE_START = "<!-- needs-table START (generated from lib/capabilities.ts) -->"
export const NEEDS_TABLE_END = "<!-- needs-table END -->"

// The table in docs/exams.md, between its two markers.
export function needsTable(): string {
  const rows = FEATURES.map((feature) => `| ${feature.name} | \`${feature.path}\` | ${feature.plays.length ? feature.plays.join(", ") : "none"} | ${feature.needs} |`)
  return [NEEDS_TABLE_START, "", "| Feature | Page | Plays | Needs from the exam |", "|---|---|---|---|", ...rows, "", NEEDS_TABLE_END].join("\n")
}
