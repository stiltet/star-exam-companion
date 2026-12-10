import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import path from "node:path"
import { stringify as stringifyYaml } from "yaml"
import { checkExamFolder } from "./exam-check.ts"
import { sourceRuleProblems } from "./exam-move.ts"
import { ID_PATTERN, PRIVATE_EXAMS_FOLDER, privateExamsDir, privateExamsProblem, publicExamsDir, findExamFolder, type Where } from "./exam-roots.ts"
import { writeFileSet, type FileSet } from "./exam-v2.ts"

// `pnpm exam:new` and `pnpm exam:import`: a new exam folder from a name, or from a deck of terms and meanings (CSV or Markdown). Both write
// a complete exam (docs/exams.md), check it with `exam:check` before keeping it, and make it private unless told otherwise.

export type Format = "csv" | "markdown"
export type Card = { term: string; meaning: string; source: string; section: string; place: string }

export type Basics = {
  id: string
  title: string
  language: string
  kind: "certification" | "course" | "school" | "notes" | "other"
  visibility: Where
  officialSources: string
  description: string
}

export const KINDS = ["certification", "course", "school", "notes", "other"] as const
export const DECK_SOURCE_ID = "Deck"

function lines(problems: string[]): string {
  return problems.map((line) => `  - ${line}`).join("\n")
}

// The files of an exam with the given cards (none for `exam:new`): sections from the cards' section names, one source for the deck.
export function examFiles(basics: Basics, cards: Card[], deck?: { title: string; url: string; licence: string }): FileSet {
  const sectionNames = [...new Set(cards.map((card) => card.section).filter((name) => name !== ""))]
  const sectionId = (name: string) => String(sectionNames.indexOf(name) + 1)
  const finished = cards.length > 0
  return {
    "exam.json": {
      schemaVersion: 2,
      id: basics.id,
      title: basics.title,
      description: basics.description,
      language: basics.language,
      kind: basics.kind,
      visibility: basics.visibility,
      officialSources: basics.officialSources,
      unnumberedLabel: "Terms",
      ...(finished ? {} : { notice: "Unfinished: this exam has no content yet. Add terms to glossary.yaml, or import a deck with pnpm exam:import." }),
      links: [],
      practice: { questions: 20, minutes: 30 },
    },
    "sections.json": sectionNames.length > 0 ? sectionNames.map((name) => ({ id: sectionId(name), title: name, studySections: [] })) : [{ id: "1", title: "All terms", studySections: [] }],
    "sources.json": deck ? [{ id: DECK_SOURCE_ID, title: deck.title, url: deck.url, licence: deck.licence }] : [],
    "glossary.yaml": stringifyYaml({
      entries: cards.map((card) => ({
        term: card.term,
        meaning: card.meaning,
        ...(card.section !== "" ? { guides: [sectionId(card.section)] } : {}),
        source: card.source,
      })),
    }),
    "scenes.json": [],
    "study.json": { sections: [], questions: [] },
    "terms.txt": "",
  }
}

// ---- reading a deck ----

// Comma, tab or semicolon separated values with quoted cells (a quote doubled inside a quoted cell, a line break inside one): the
// shapes spreadsheets and Quizlet and Anki exports write. The separator is the one the first line uses most.
export function csvRows(text: string): string[][] {
  const body = text.replace(/^﻿/, "")
  const first = body.split(/\r?\n/, 1)[0] ?? ""
  const separator = [",", "\t", ";"].map((candidate) => ({ candidate, count: first.split(candidate).length })).sort((a, b) => b.count - a.count)[0]?.candidate ?? ","
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let quoted = false
  const endCell = () => {
    row.push(cell)
    cell = ""
  }
  const endRow = () => {
    endCell()
    if (row.some((value) => value.trim() !== "")) rows.push(row)
    row = []
  }
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index] as string
    if (quoted) {
      if (char === '"' && body[index + 1] === '"') {
        cell += '"'
        index += 1
      } else if (char === '"') {
        quoted = false
      } else {
        cell += char
      }
    } else if (char === '"' && cell === "") {
      quoted = true
    } else if (char === separator) {
      endCell()
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && body[index + 1] === "\n") index += 1
      endRow()
    } else {
      cell += char
    }
  }
  if (quoted) throw new Error("A quoted cell is never closed.")
  endRow()
  return rows
}

const TERM_HEADERS = ["term", "front"]
const MEANING_HEADERS = ["meaning", "definition", "back"]

export type Parsed = { cards: Card[]; problems: string[] }

export function parseCsv(text: string): Parsed {
  const rows = csvRows(text)
  const header = (rows[0] ?? []).map((cell) => cell.trim().toLowerCase())
  const column = (names: string[]) => header.findIndex((name) => names.includes(name))
  const term = column(TERM_HEADERS)
  const meaning = column(MEANING_HEADERS)
  const source = column(["source"])
  const section = column(["section"])
  if (term < 0 || meaning < 0) {
    return { cards: [], problems: ["row 1: the first row must name the columns, at least term and meaning (and optionally source and section)"] }
  }
  const cards: Card[] = []
  const problems: string[] = []
  rows.slice(1).forEach((cells, index) => {
    const place = `row ${index + 2}`
    const cell = (at: number) => (at < 0 ? "" : (cells[at] ?? "").trim())
    if (cell(term) === "") problems.push(`${place}: the term is empty`)
    if (cell(meaning) === "") problems.push(`${place}: ${cell(term) ? `"${cell(term)}"` : "the term"} has no meaning`)
    if (cell(term) !== "" && cell(meaning) !== "") cards.push({ term: cell(term), meaning: cell(meaning), source: cell(source), section: cell(section), place })
  })
  return { cards, problems }
}

// `# Section`, then `## Term` and its meaning on the lines below, with an optional `Source: ...` line.
export function parseMarkdown(text: string): Parsed {
  const cards: Card[] = []
  const problems: string[] = []
  let section = ""
  let current: { term: string; place: string; meaning: string[]; source: string } | null = null
  const close = () => {
    if (!current) return
    const meaning = current.meaning.join(" ").replace(/\s+/g, " ").trim()
    if (meaning === "") problems.push(`${current.place}: "${current.term}" has no meaning`)
    else cards.push({ term: current.term, meaning, source: current.source, section, place: current.place })
    current = null
  }
  text.replace(/^﻿/, "").split(/\r?\n/).forEach((raw, index) => {
    const place = `line ${index + 1}`
    const line = raw.trim()
    const heading = line.match(/^(#{1,2})(?:\s+(.*))?$/)
    if (heading) {
      const title = (heading[2] ?? "").trim()
      if (heading[1] === "#") {
        close()
        section = title
        if (title === "") problems.push(`${place}: a section heading has no title`)
      } else {
        close()
        if (title === "") problems.push(`${place}: a term heading has no term`)
        else current = { term: title, place, meaning: [], source: "" }
      }
      return
    }
    if (line === "") return
    if (!current) {
      problems.push(`${place}: text outside a term (start each term with ## Term)`)
      return
    }
    const cited = line.match(/^source:\s*(.*)$/i)
    if (cited) current.source = (cited[1] ?? "").trim()
    else current.meaning.push(line)
  })
  close()
  return { cards, problems }
}

export function parseDeck(text: string, format: Format): Parsed {
  const parsed = format === "csv" ? parseCsv(text) : parseMarkdown(text)
  const first = new Map<string, Card>()
  for (const card of parsed.cards) {
    const key = card.term.toLowerCase()
    const earlier = first.get(key)
    if (earlier) parsed.problems.push(`${card.place}: the term "${card.term}" is already at ${earlier.place}`)
    else first.set(key, card)
  }
  if (parsed.cards.length === 0 && parsed.problems.length === 0) parsed.problems.push("the deck holds no terms")
  return parsed
}

export function formatOf(file: string, given: string | undefined): Format {
  if (given !== undefined) {
    if (given === "csv" || given === "markdown") return given
    throw new Error(`--format must be csv or markdown, not "${given}".`)
  }
  const extension = path.extname(file).toLowerCase()
  if (extension === ".csv" || extension === ".tsv") return "csv"
  if (extension === ".md" || extension === ".markdown") return "markdown"
  throw new Error(`Cannot tell the format of ${path.basename(file)}: give --format csv or --format markdown.`)
}

// ---- writing the exam ----

export type Created = { id: string; where: Where; dir: string; terms: number }

// The folder the exam goes in, refused when the id is bad or taken or the root cannot be used.
function targetFolder(root: string, id: string, visibility: Where): string {
  if (!ID_PATTERN.test(id) || id === PRIVATE_EXAMS_FOLDER) throw new Error(`"${id}" is not an exam id: use lower case words joined by hyphens, such as maths-basics.`)
  if (findExamFolder(root, id)) throw new Error(`An exam "${id}" already exists; nothing was written.`)
  if (visibility === "private") {
    const problem = privateExamsProblem(root)
    if (problem) throw new Error(problem)
  }
  const base = visibility === "private" ? privateExamsDir(root) : publicExamsDir(root)
  if (!base) throw new Error("The private exams folder is not usable.")
  return path.join(base, id)
}

// Writes the files, checks the folder like `exam:check` does, and removes it again if anything is wrong, so a refused import leaves nothing.
async function writeChecked(root: string, basics: Basics, files: FileSet, terms: number): Promise<Created> {
  const dir = targetFolder(root, basics.id, basics.visibility)
  mkdirSync(path.dirname(dir), { recursive: true })
  writeFileSet(files, dir)
  const checked = await checkExamFolder({ id: basics.id, dir, where: basics.visibility })
  if (checked.problems.length > 0) {
    rmSync(dir, { recursive: true, force: true })
    throw new Error(`The exam ${basics.id} did not pass the check, so nothing was kept:\n${lines(checked.problems)}`)
  }
  return { id: basics.id, where: basics.visibility, dir, terms }
}

export async function newExam(root: string, basics: Basics): Promise<Created> {
  if (basics.visibility === "public") {
    // A new empty exam has no source yet: a public one is made by `exam:move --public` once it has content and sources.
    throw new Error("A new exam starts private: add its content, then publish it with pnpm exam:move <exam> --public.")
  }
  return writeChecked(root, basics, examFiles(basics, []), 0)
}

export type ImportRequest = {
  basics: Basics
  file: string
  format: Format
  deck: { title: string; url: string; licence: string }
}

export async function importExam(root: string, request: ImportRequest): Promise<Created> {
  const { basics, file, format, deck } = request
  if (!existsSync(file)) throw new Error(`There is no file ${file}.`)
  const problems: string[] = []
  if (basics.visibility === "public") problems.push(...sourceRuleProblems([{ id: DECK_SOURCE_ID, title: deck.title, url: deck.url, licence: deck.licence }]))
  const parsed = parseDeck(readFileSync(file, "utf8"), format)
  problems.push(...parsed.problems)
  if (problems.length > 0) throw new Error(`The deck cannot be imported, nothing was written:\n${lines(problems)}`)
  const cards = parsed.cards.map((card) => ({ ...card, source: card.source === "" ? DECK_SOURCE_ID : `${DECK_SOURCE_ID}, ${card.source}` }))
  return writeChecked(root, basics, examFiles(basics, cards, deck), cards.length)
}
