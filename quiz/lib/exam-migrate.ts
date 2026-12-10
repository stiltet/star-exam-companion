import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { stringify as stringifyYaml } from "yaml"
import { SCHEMA_VERSION } from "./exam-schema.ts"
import type { FileSet } from "./exam-v2.ts"
import { parseSections } from "./learn.ts"
import { SOURCE_URLS } from "./sources.ts"

// The migrator from exam format v1 (exam.json without schemaVersion, glossary.md, sections.md, courses.json) to v2. Every
// migrator has a deep-equal test: the exam that v2 loads from the migrated files equals the exam v1 loaded. Version 1 exams are
// all Google certifications, so the vendor, the kind and the statement of what is official are filled in from that fact.

type V1Meta = {
  id: string
  title: string
  certification: string
  description: string
  keywords?: string[]
  unnumberedLabel: string
  examPage: string
  examGuide: string
  learningPath: string
  notice?: string
  homeNotice?: string
  links: { label: string; href: string }[]
  notAsked?: string[]
  exam: { questions: number; minutes: number }
  reading: boolean
  sectionOf: Record<string, string>
}

type Entry = { term: string; meaning: string; guides: string[]; source: string; examNames: string[]; renamed: { from: string; to: string }[] }

const OFFICIAL = "The vendor's own certification pages, exam guide, study guide, course text and product documentation."

// The rows of the Markdown glossary, as the v1 parser read them, with each row's rename markers kept on the row.
function entriesFromMarkdown(markdown: string): Entry[] {
  const entries: Entry[] = []
  for (const line of markdown.split("\n")) {
    if (!line.startsWith("| ")) continue
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim())
    if (cells.length < 4) continue
    const [term, meaning, guide, source] = cells
    if (!term || term === "Term" || term.startsWith("---")) continue
    const renamed: Entry["renamed"] = []
    if (meaning.includes("**Renamed:**")) {
      const markers = [...meaning.matchAll(/\*\*Renamed:\*\*\s*([^*]+?)(?:\. |$)/g)]
      if (markers.length === 0) throw new Error(`glossary.md row "${term}": Renamed marker cannot be read`)
      for (const marker of markers) {
        const pair = /^(.+?) => (.+)$/.exec((marker[1] ?? "").trim().replace(/\.$/, ""))
        if (!pair?.[1] || !pair[2]) throw new Error(`glossary.md row "${term}": Renamed marker cannot be read`)
        renamed.push({ from: pair[1].trim(), to: pair[2].trim() })
      }
    }
    // The names the exam guide uses, read from the row before the rename marker is cut off its meaning.
    const examNames = [...meaning.matchAll(/\*\*Exam guide:\*\*\s*([^*]+?)\.(?:\s|$)/g)].flatMap((marker) => (marker[1] ? [marker[1].trim()] : []))
    entries.push({
      term,
      meaning: meaning.replace(/\s*\*\*Renamed:\*\*.*$/g, "").trim(),
      guides: (guide ?? "").split(",").map((part) => part.trim()).filter((part) => part && part !== "—"),
      source: source ?? "",
      examNames,
      renamed,
    })
  }
  return entries
}

// The legend of the Markdown glossary names each source key: "- **SG** — Google's [study guide](...), with page".
function legendTitles(markdown: string): Record<string, string> {
  const titles: Record<string, string> = {}
  for (const line of markdown.split("\n")) {
    const match = /^- \*\*([^*]+)\*\* — (.+)$/.exec(line)
    if (match?.[1] && match[2]) titles[match[1]] = match[2].replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").trim()
  }
  return titles
}

export function migrateV1(dir: string, id: string): FileSet {
  const read = (name: string): string => readFileSync(path.join(dir, name), "utf8")
  const meta = JSON.parse(read("exam.json")) as V1Meta
  if ((meta as { schemaVersion?: unknown }).schemaVersion !== undefined) throw new Error(`Exam ${id} is already in a newer format`)
  const markdown = read("glossary.md")
  const entries = entriesFromMarkdown(markdown)
  const titles = legendTitles(markdown)

  const sectionRows = parseSections(read("sections.md"))
  const sections = sectionRows.map((section) => ({
    id: String(section.id),
    title: section.title,
    weight: section.weight,
    studySections: Object.entries(meta.sectionOf ?? {}).filter(([, number]) => number === String(section.id)).map(([studyId]) => studyId),
  }))

  const keyOf = (source: string) => (source.split(",")[0]?.trim() ?? "").replace(/\s+p\..*$/, "")
  const usedKeys = [...new Set(entries.filter((entry) => !/\(https?:\/\/[^)]+\)/.test(entry.source)).map((entry) => keyOf(entry.source)))].filter((key) => SOURCE_URLS[key])
  const sources = usedKeys.map((key) => ({ id: key, title: titles[key] ?? key, url: SOURCE_URLS[key] as string }))

  const examJson = {
    schemaVersion: SCHEMA_VERSION,
    id: meta.id,
    title: meta.title,
    description: meta.description,
    language: "en",
    kind: "certification",
    visibility: "public",
    officialSources: OFFICIAL,
    vendor: "google",
    certification: { name: meta.certification, examPage: meta.examPage, examGuide: meta.examGuide, learningPath: meta.learningPath },
    ...(meta.keywords ? { keywords: meta.keywords } : {}),
    unnumberedLabel: meta.unnumberedLabel,
    ...(meta.notice !== undefined ? { notice: meta.notice } : {}),
    ...(meta.homeNotice !== undefined ? { homeNotice: meta.homeNotice } : {}),
    links: meta.links,
    ...(meta.notAsked ? { notAsked: meta.notAsked } : {}),
    practice: meta.exam,
  }

  const validated = markdown.match(/Validated against Google docs: (\d{4}-\d{2}-\d{2})/)?.[1]
  const glossaryYaml = stringifyYaml({ ...(validated ? { validated } : {}), entries: entries.map(({ renamed, examNames, ...entry }) => ({ ...entry, ...(examNames.length ? { examNames } : {}), ...(renamed.length ? { renamed } : {}) })) }, { lineWidth: 0 })

  const files: FileSet = {
    "exam.json": examJson,
    "sections.json": sections,
    "sources.json": sources,
    "glossary.yaml": glossaryYaml,
    "scenes.json": JSON.parse(read("scenes.json")),
    "study.json": JSON.parse(read("study.json")),
    "terms.txt": read("terms.txt"),
  }
  if (meta.reading) files["reading.json"] = { source: "google", ...(JSON.parse(read("courses.json")) as object) }
  return files
}

// Writes a file set into a folder: JSON with two-space indent and a final newline, the YAML and the text as they are.
export function writeFileSet(files: FileSet, dir: string): void {
  mkdirSync(dir, { recursive: true })
  const put = (name: string, value: unknown) => writeFileSync(path.join(dir, name), typeof value === "string" ? value : `${JSON.stringify(value, null, 2)}\n`)
  // exam.json last: it is the file that says the folder is format 2, so a write that stops half way leaves a folder a second run can still migrate.
  for (const [name, value] of Object.entries(files)) if (name !== "exam.json") put(name, value)
  if ("exam.json" in files) put("exam.json", files["exam.json"])
}

// True when the folder is in format v1: it has an exam.json that names no schemaVersion.
export function isV1Folder(dir: string): boolean {
  const file = path.join(dir, "exam.json")
  if (!existsSync(file)) return false
  try {
    return (JSON.parse(readFileSync(file, "utf8")) as { schemaVersion?: unknown } | null)?.schemaVersion === undefined
  } catch {
    // A file that is not JSON is not a folder the migrator can read.
    return false
  }
}
