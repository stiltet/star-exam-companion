// What every reading source fills and the reader consumes: the course's text as four lists (the common bundle shape), the
// answer a loader gives, and the kind of failure a private course reports. The sources themselves (a vendor's public courses,
// a private copy kept on this server) live elsewhere and never import each other through here.
import type { PageSummary } from "./reading-view.ts"

export const PARTS = ["contentObjects", "articles", "blocks", "components"] as const

export type Node = Record<string, unknown> & { _id?: string; _parentId?: string; _sortOrder?: number; _type?: string; _isEnabled?: boolean; _isHidden?: boolean }

export type Bundle = Record<(typeof PARTS)[number], Node[]>

// problem: only a private course says what kind of failure it was, a saved file ("record") or the folder itself ("folder").
export type CourseProblem = "record" | "folder"

// orderUnchecked: a private course whose lesson order could not be checked against the vendor's saved list (no trusted crawl manifest yet).
export type Loaded = { ok: true; bundle: Bundle; pages: PageSummary[]; ids: string[]; orderUnchecked?: true; lessonHrefs?: Record<string, string> } | { ok: false; error: string; problem?: CourseProblem }
