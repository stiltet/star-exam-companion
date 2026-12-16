import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { parse as parseYaml } from "yaml"
import { readExamV2, isV1Folder, sourceUrlFrom } from "./exam-v2.ts"
import { sourcesSchema } from "./exam-schema.ts"
import { examFolders, findExamFolder, type ExamFolder, type Where } from "./exam-roots.ts"
import { leaksIn, sourceRuleProblems } from "./exam-move.ts"
import { unaskedNames } from "./round.ts"

// `pnpm exam:check`: every rule an exam follows, reported as named problems, one line each, so a person can find and fix them all in
// one go. The loader stops at the first fault it throws; this reads the files again to name the rest.

export type Checked = { id: string; where: Where; dir: string; problems: string[]; facts: string }

const NAME_ISSUE = /^glossary\.yaml entries\.\d+\.(term|meaning|source): /

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, "utf8"))
}

// A glossary row with no term, meaning or source, named by its term or its place, which is what a person looks for.
function glossaryRowProblems(dir: string): string[] {
  const file = path.join(dir, "glossary.yaml")
  if (!existsSync(file)) return []
  let value: unknown
  try {
    value = parseYaml(readFileSync(file, "utf8"))
  } catch {
    // The loader names a YAML that does not parse.
    return []
  }
  const entries = (value as { entries?: unknown } | null)?.entries
  if (!Array.isArray(entries)) return []
  const blank = (cell: unknown) => typeof cell !== "string" || cell.trim() === ""
  const found: string[] = []
  entries.forEach((entry: unknown, index: number) => {
    const row = (entry ?? {}) as Record<string, unknown>
    const name = blank(row.term) ? `entry ${index + 1}` : `"${String(row.term).trim()}"`
    if (blank(row.term)) found.push(`glossary.yaml: entry ${index + 1} has no term`)
    if (blank(row.meaning)) found.push(`glossary.yaml: ${name} has no meaning`)
    if (blank(row.source)) found.push(`glossary.yaml: ${name} has no source`)
  })
  return found
}

export function loaderProblems(error: unknown, id: string, rowProblems: string[]): string[] {
  const message = error instanceof Error ? error.message : String(error)
  // The exam's name comes from the command line, so the prefix is compared as text and never built into a pattern.
  const prefix = `Exam ${id}: `
  const rest = message.startsWith(prefix) ? message.slice(prefix.length) : ""
  const parts = rest ? rest.split("; ") : [message]
  // A row problem is named by its term above; the loader's own line for the same fault names only its number.
  return parts.filter((part) => rowProblems.length === 0 || !NAME_ISSUE.test(part))
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

// What the loader cannot know from one file: how the files agree with one another.
function crossFileProblems(folder: ExamFolder, exam: ReturnType<typeof readExamV2>, sources: ReturnType<typeof sourcesSchema.parse>): string[] {
  const found: string[] = []
  if (exam.meta.visibility !== folder.where) {
    found.push(`exam.json says visibility "${exam.meta.visibility}" but the folder is in the ${folder.where} exams folder: move it with pnpm exam:move ${folder.id} --${exam.meta.visibility}`)
  }
  if (!exam.glossary.ok) return found
  const terms = exam.glossary.glossary.terms
  if (terms.length === 0 && !exam.meta.notice) found.push("glossary.yaml has no entries and exam.json has no notice saying the exam is unfinished")

  const seen = new Map<string, string>()
  for (const entry of terms) {
    const key = entry.term.trim().toLowerCase()
    const first = seen.get(key)
    if (first !== undefined) found.push(`glossary.yaml: the term "${entry.term}" appears twice (also as "${first}")`)
    else seen.set(key, entry.term)
    if (entry.source.trim() && sourceUrlFrom(entry.source, sources) === "") {
      found.push(`glossary.yaml: "${entry.term}" cites source "${entry.source}", which sources.json does not list (use a listed source id, or put a link in parentheses)`)
    }
  }

  const sceneIds = new Set<string>()
  for (const scene of exam.scenes) {
    if (sceneIds.has(scene.id)) found.push(`scenes.json: the scene id "${scene.id}" appears twice`)
    sceneIds.add(scene.id)
    if (!seen.has(scene.correct.trim().toLowerCase())) found.push(`scenes.json: scene "${scene.id}" has the answer "${scene.correct}", which is not a glossary term`)
    const name = new RegExp(`\\b${escaped(scene.correct)}\\b`, "i")
    if (name.test(scene.scene) || name.test(scene.constraint)) found.push(`scenes.json: scene "${scene.id}" names its own answer`)
  }
  for (const name of exam.terms) if (!seen.has(name.toLowerCase())) found.push(`terms.txt: "${name}" has no glossary entry`)
  // Rule 15: every term the exam names is the answer to a voice scene, directly or through the other name of a renamed pair. An exam with
  // no scenes yet has no voice quiz to cover, and says so on its pages.
  if (exam.scenes.length > 0) {
    const renames = exam.glossary.ok ? exam.glossary.glossary.renames : []
    for (const name of unaskedNames(exam.terms, exam.scenes, renames, exam.meta.notAsked ?? [])) {
      found.push(`terms.txt: "${name}" is not the answer to any voice scene (add a scene for it, or list it in notAsked in exam.json)`)
    }
  }

  for (const section of exam.study.sections) if (!Object.hasOwn(exam.meta.sectionOf, section.id)) found.push(`study.json: section "${section.id}" is not listed in any section's studySections in sections.json`)
  const questionIds = new Set<string>()
  for (const question of exam.study.questions) {
    if (questionIds.has(question.id)) found.push(`study.json: the question id "${question.id}" appears twice`)
    questionIds.add(question.id)
    if (!Object.hasOwn(exam.meta.sectionOf, question.sectionId)) found.push(`study.json: question "${question.id}" is in section "${question.sectionId}", which is not listed in sections.json`)
  }
  return found
}

// One exam folder checked, in the order a person fixes things: the files, then how they agree, then the rule for a public exam.
export async function checkExamFolder(folder: ExamFolder): Promise<Checked> {
  const { id, dir, where } = folder
  const problems: string[] = []
  if (isV1Folder(dir)) return { id, where, dir, problems: [`is in format 1, which the quiz no longer reads: upgrade it with pnpm exam:migrate ${id}`], facts: "" }
  const rows = glossaryRowProblems(dir)
  problems.push(...rows)

  let facts = ""
  try {
    const exam = readExamV2(dir, id)
    const sources = sourcesSchema.parse(readJson(path.join(dir, "sources.json")))
    problems.push(...crossFileProblems(folder, exam, sources))
    if (where === "public") {
      problems.push(...sourceRuleProblems(sources))
      problems.push(...(await leaksIn(dir)))
    }
    const terms = exam.glossary.ok ? exam.glossary.glossary.terms.length : 0
    facts = `${terms} terms, ${exam.scenes.length} scenes, ${exam.study.questions.length} written questions`
  } catch (error) {
    // Reported, not dropped: the loader's message becomes the named problems of this exam.
    problems.push(...loaderProblems(error, id, rows))
  }
  return { id, where, dir, problems, facts }
}

// Checks one exam by id, or every exam on the server (public and private) when no id is given.
export async function checkExams(root: string, id?: string): Promise<Checked[]> {
  if (id !== undefined) {
    const folder = findExamFolder(root, id)
    if (!folder) throw new Error(`There is no exam "${id}" to check.`)
    return [await checkExamFolder(folder)]
  }
  const folders = examFolders(root)
  const results: Checked[] = []
  for (const folder of folders) {
    const result = await checkExamFolder(folder)
    if (folders.filter((other) => other.id === folder.id).length > 1) result.problems.push(`the id "${folder.id}" is in both exams/ and the private store: move or remove one of them`)
    results.push(result)
  }
  return results
}
