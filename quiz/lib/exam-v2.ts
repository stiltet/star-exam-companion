import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { parse as parseYaml } from "yaml"
import type { ZodType } from "zod"
import { coursesFrom, noReadingFrom } from "./exam-courses.ts"
import { describeIssues, examJsonSchema, glossarySchema, readingSchema, scenesSchema, sectionsSchema, sourcesSchema, studySchema, type SourcesJson } from "./exam-schema.ts"
import type { Exam, ExamMeta, ExamSection, Scene } from "./exam.ts"
import type { Glossary, Rename, Term } from "./sources.ts"

// Reads an exam folder in format v2 (docs/architecture.md, section 3) into the same Exam the app already uses. The files arrive
// as a FileSet, parsed JSON and text, so a migrated folder can be checked without touching the disk.

export type FileSet = {
  "exam.json": unknown
  "sections.json": unknown
  "sources.json": unknown
  // The text of glossary.yaml, parsed here so a YAML error names the file.
  "glossary.yaml": string
  "scenes.json": unknown
  "study.json": unknown
  // The text of terms.txt: every term the exam guide names, one per line.
  "terms.txt": string
  // Absent for an exam with nothing to read aloud.
  "reading.json"?: unknown
}

export const V2_FILES = ["exam.json", "sections.json", "sources.json", "glossary.yaml", "scenes.json", "study.json", "terms.txt", "reading.json"] as const

function check<T>(file: string, schema: ZodType<T>, value: unknown, id: string): T {
  const result = schema.safeParse(value)
  if (result.success) return result.data
  throw new Error(`Exam ${id}: ${describeIssues(file, result.error).join("; ")}`)
}

// An https link in parentheses wins (sources.json takes https only, so an inline http link is not an address either); otherwise the first word of the source, without a page, names an entry of sources.json.
export function sourceUrlFrom(source: string, sources: SourcesJson): string {
  const link = source.match(/\((https:\/\/[^)]+)\)/)
  if (link?.[1]) return link[1]
  const key = (source.split(",")[0]?.trim() ?? "").replace(/\s+p\..*$/, "")
  return sources.find((entry) => entry.id === key)?.url ?? ""
}

export function examFromFiles(files: FileSet, id: string, dir: string): Exam {
  const json = check("exam.json", examJsonSchema, files["exam.json"], id)
  if (json.id !== id) throw new Error(`Exam ${id}: exam.json id is "${json.id}", the folder is "${id}"`)
  const sectionsJson = check("sections.json", sectionsSchema, files["sections.json"], id)
  const sources = check("sources.json", sourcesSchema, files["sources.json"], id)
  let yamlValue: unknown
  try {
    yamlValue = parseYaml(files["glossary.yaml"])
  } catch (error) {
    throw new Error(`Exam ${id}: glossary.yaml: ${error instanceof Error ? error.message : String(error)}`)
  }
  const glossaryJson = check("glossary.yaml", glossarySchema, yamlValue, id)
  const scenes = check("scenes.json", scenesSchema, files["scenes.json"], id)
  const study = check("study.json", studySchema, files["study.json"], id)
  const reading = files["reading.json"] === undefined ? undefined : check("reading.json", readingSchema, files["reading.json"], id)

  const weighted = sectionsJson.filter((section) => section.weight !== undefined).length
  if (weighted !== 0 && weighted !== sectionsJson.length) throw new Error(`Exam ${id}: sections.json: give every section a weight or none`)
  // The weights are percentages of the exam: the section labels and the Test exam's mix of questions read them as such.
  const total = sectionsJson.reduce((sum, section) => sum + (section.weight ?? 0), 0)
  if (weighted !== 0 && Math.abs(total - 100) > 0.001) throw new Error(`Exam ${id}: sections.json: the weights add up to ${total}, not 100`)
  const sections: ExamSection[] = sectionsJson.map((section) => ({ id: Number(section.id), title: section.title, weight: section.weight ?? 100 / sectionsJson.length }))
  const sectionOf: Record<string, string> = {}
  // Defined, not assigned: assigning to a study section called __proto__ would change the object's prototype and drop the entry.
  for (const section of sectionsJson) for (const studyId of section.studySections) Object.defineProperty(sectionOf, studyId, { value: section.id, enumerable: true, writable: true, configurable: true })

  const cert = json.certification
  const meta: ExamMeta = {
    id: json.id,
    title: json.title,
    language: json.language,
    visibility: json.visibility,
    certification: cert?.name ?? json.title,
    description: json.description,
    unnumberedLabel: json.unnumberedLabel,
    links: json.links,
    exam: json.practice,
    reading: reading !== undefined,
    sectionOf,
    ...(cert !== undefined ? { examPage: cert.examPage, examGuide: cert.examGuide, learningPath: cert.learningPath } : {}),
    ...(json.vendor !== undefined ? { vendor: json.vendor } : {}),
    ...(json.notice !== undefined ? { notice: json.notice } : {}),
    ...(json.homeNotice !== undefined ? { homeNotice: json.homeNotice } : {}),
    ...(json.keywords !== undefined ? { keywords: json.keywords } : {}),
    ...(json.notAsked !== undefined ? { notAsked: json.notAsked } : {}),
  }

  const terms: Term[] = glossaryJson.entries.map((entry) => ({
    term: entry.term,
    meaning: entry.meaning,
    guides: entry.guides,
    source: entry.source,
    sourceUrl: sourceUrlFrom(entry.source, sources),
  }))
  const seen = new Set<string>()
  const renames: Rename[] = []
  for (const entry of glossaryJson.entries) {
    for (const pair of entry.renamed) {
      const key = `${pair.from} => ${pair.to}`
      if (seen.has(key)) continue
      seen.add(key)
      renames.push({ oldName: pair.from, newName: pair.to })
    }
  }
  const examNames = new Set<string>()
  for (const entry of glossaryJson.entries) {
    for (const name of entry.examNames) examNames.add(name)
  }
  const glossary: Glossary = { terms, renames, examNames: [...examNames], namesChecked: glossaryJson.validated ?? null }

  return {
    meta,
    dir,
    glossary: { ok: true, glossary },
    sections,
    terms: files["terms.txt"].split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#")),
    scenes: scenes as Scene[],
    study: { sections: study.sections, questions: study.questions },
    courses: reading ? coursesFrom(reading, id, "reading.json") : [],
    noReading: reading ? noReadingFrom(reading, id, "reading.json") : [],
  }
}

// Reads the files of a v2 folder from disk and builds the exam.
export function readExamV2(dir: string, id: string): Exam {
  const read = (name: string): string => {
    const file = path.join(dir, name)
    if (!existsSync(file)) throw new Error(`Exam ${id} has no ${name}`)
    return readFileSync(file, "utf8")
  }
  const json = (name: string): unknown => {
    try {
      return JSON.parse(read(name))
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error(`Exam ${id}: ${name} is not valid JSON: ${error.message}`)
      throw error
    }
  }
  const files: FileSet = {
    "exam.json": json("exam.json"),
    "sections.json": json("sections.json"),
    "sources.json": json("sources.json"),
    "glossary.yaml": read("glossary.yaml"),
    "scenes.json": json("scenes.json"),
    "study.json": json("study.json"),
    "terms.txt": read("terms.txt"),
    ...(existsSync(path.join(dir, "reading.json")) ? { "reading.json": json("reading.json") } : {}),
  }
  return examFromFiles(files, id, dir)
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
