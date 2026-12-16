import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs"
import path from "node:path"
import { ID_PATTERN } from "../../../lib/exam-roots.ts"
import { stringify as stringifyYaml } from "yaml"
import { isExamId } from "../../../lib/exam-roots.ts"
import { SCHEMA_VERSION } from "../../../lib/exam-schema.ts"
import { isV1Folder, readExamV2, writeFileSet, type FileSet } from "../../../lib/exam-v2.ts"
import { parseSections } from "../../../lib/learn.ts"
import { knownSourceUrl } from "./glossary-md.ts"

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

// The migrator cannot know what lets a source be published, so a source gets a licence only when the author says one (the `licence` argument).
export function migrateV1(dir: string, id: string, licence?: string): FileSet {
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

  // Format 2 reads an inline source link only when it is https, so an http one is refused here, where the row can be named, rather than
  // left to fail exam:check as a row with no source address.
  for (const entry of entries) {
    if (/\(http:\/\/[^)]+\)/i.test(entry.source)) throw new Error(`glossary.md row "${entry.term}": the source link is http, and a source address must be https`)
  }

  const keyOf = (source: string) => (source.split(",")[0]?.trim() ?? "").replace(/\s+p\..*$/, "")
  // The same pattern the format 2 reader uses for an inline address (lower case https only), so a row it would still read by key keeps its key here.
  const usedKeys = [...new Set(entries.filter((entry) => !/\(https:\/\/[^)]+\)/.test(entry.source)).map((entry) => keyOf(entry.source)))].filter((key) => knownSourceUrl(key) !== undefined)
  const sources = usedKeys.map((key) => ({ id: key, title: Object.hasOwn(titles, key) ? (titles[key] as string) : key, url: knownSourceUrl(key) as string, ...(licence ? { licence } : {}) }))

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

function assertNoLinks(dir: string, id: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) throw new Error(`Exam ${id} must not contain linked files.`)
    if (entry.isDirectory()) assertNoLinks(path.join(dir, entry.name), id)
  }
}

// The files format v1 had and format v2 replaces.
const V1_ONLY_FILES = ["glossary.md", "sections.md", "courses.json"]

// Upgrades a v1 folder to v2 where it stands. The new files are built first, then written over a copy of the folder beside it, and the
// copy is read as a format 2 exam. Only a copy that reads replaces the folder, by two renames, so a folder that cannot be migrated, a
// write that fails part way and an upgrade that does not read all leave the original exactly as it was, with no copy left behind.
// `licence` is written on every source when given. `afterWrite` is for a test: it runs on the copy before it is read.
export function migrateInPlace(dir: string, id: string, licence?: string, afterWrite?: (staged: string) => void): void {
  // The copy keeps a link as a link and the new files are written into it, so a link would be written through to wherever it leads:
  // the loader refuses linked files in an exam, and so does the upgrade, before anything is read or written.
  assertNoLinks(dir, id)
  const files = migrateV1(dir, id, licence)
  // Names that are no exam id, so no listing reads them as exams while the upgrade runs. The copy is made in a holder folder that is new
  // and its own, so a folder or an upgrade already there is never touched.
  const holder = mkdtempSync(`${dir}.migrating-`)
  const staged = path.join(holder, id)
  const old = `${dir}.replaced`
  try {
    cpSync(dir, staged, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true })
    writeFileSet(files, staged)
    for (const name of V1_ONLY_FILES) rmSync(path.join(staged, name), { force: true })
    afterWrite?.(staged)
    readExamV2(staged, id)
  } catch (error) {
    rmSync(holder, { recursive: true, force: true })
    throw error
  }
  renameSync(dir, old)
  try {
    renameSync(staged, dir)
  } catch (error) {
    renameSync(old, dir)
    rmSync(holder, { recursive: true, force: true })
    throw error
  }
  rmSync(holder, { recursive: true, force: true })
  rmSync(old, { recursive: true, force: true })
}

// What `pnpm exam:migrate [exam ...]` does: upgrades the named exams under root/exams, or every exam still in format v1 when none is named.
// An exam that is already format v2 is reported as not migrated, and a name with no folder is an error. `licence` is written on every source
// when given; without it the sources carry none and exam:check says which one needs it.
export function migrateExams(root: string, ids: string[], licence?: string): { id: string; migrated: boolean }[] {
  const exams = path.join(root, "exams")
  for (const id of ids) if (!ID_PATTERN.test(id)) throw new Error(`"${id}" is not an exam id: use the folder name under exams/, such as maths-basics.`)
  const named = ids.length > 0 ? ids : readdirSync(exams, { withFileTypes: true }).filter((entry) => entry.isDirectory() && isV1Folder(path.join(exams, entry.name))).map((entry) => entry.name)
  // Every exam named is checked before any is changed, so a name that does not exist (a licence cut at its first space by the shell, say) stops the command with nothing written.
  for (const id of named) if (!existsSync(path.join(exams, id, "exam.json"))) throw new Error(`Exam ${id} has no folder with an exam.json under exams/`)
  return named.map((id) => {
    // A name is an exam id, never a path: the folder is rewritten and its old files removed.
    if (!isExamId(id)) throw new Error(`"${id}" is not an exam name: use lower case words joined by hyphens`)
    const dir = path.join(exams, id)
    if (!isV1Folder(dir)) return { id, migrated: false }
    migrateInPlace(dir, id, licence)
    return { id, migrated: true }
  })
}
