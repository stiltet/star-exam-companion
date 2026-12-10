import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { checkedParts, indexParts, leakIn } from "./check-static-exams.ts"
import { loadExam } from "./exam.ts"
import { readExamV2 } from "./exam-v2.ts"
import { findExamFolder, privateExamsDir, privateExamsProblem, publicExamsDir, type Where } from "./exam-roots.ts"
import { allPrivateReadings, privateReadingRoot } from "./private-reading.ts"
import { sourcesSchema } from "./exam-schema.ts"

// The source rule for a public exam (decision D2): every source it cites says what lets it be published, as a licence or as the words
// "own words" when the exam's text is the author's own. Returns what is wrong, one line each; empty when the rule holds.
export function sourceRuleProblems(sources: unknown): string[] {
  const parsed = sourcesSchema.safeParse(sources)
  if (!parsed.success) return parsed.error.issues.map((issue) => `sources.json ${issue.path.join(".") || "(whole file)"}: ${issue.message}`)
  if (parsed.data.length === 0) return ["sources.json lists no source"]
  return parsed.data.filter((source) => !source.licence?.trim()).map((source) => `source ${source.id} has no licence (write the licence, or "own words" when the text is yours)`)
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesUnder(path.join(dir, entry.name)) : [path.join(dir, entry.name)]))
}

// What a move to public must not carry: the private store's path, or text from a private reading, in any of the exam's files.
async function leaksIn(dir: string): Promise<string[]> {
  const records = await allPrivateReadings()
  const captured = indexParts([...new Set(records.flatMap((record) => checkedParts(record.text)))])
  const store = privateReadingRoot().replace(/\s+/g, " ").trim()
  const found: string[] = []
  for (const file of filesUnder(dir)) {
    const leak = leakIn(file, store, captured)
    if (leak) found.push(`${path.relative(dir, file)} holds ${leak === "path" ? "the private store's path" : "text from a private reading"}`)
  }
  return found
}

function trackedByGit(root: string, dir: string): boolean {
  const run = spawnSync("git", ["ls-files", "--", dir], { cwd: root, encoding: "utf8" })
  return run.status === 0 && run.stdout.trim() !== ""
}

export type Moved = { id: string; from: Where; to: Where; dir: string; notes: string[] }

// Moves an exam between exams/ (public, committed) and the private store (never committed or published), and rewrites its
// visibility to match. A move to public first runs the source rule and the leak checks and refuses on any problem. The copy is
// loaded from its new place before the old folder is removed, so a failed move leaves the exam where it was.
export async function moveExam(root: string, id: string, to: Where): Promise<Moved> {
  const folder = findExamFolder(root, id)
  if (!folder) throw new Error(`There is no exam "${id}" to move.`)
  if (folder.where === to) throw new Error(`Exam ${id} is already ${to}.`)
  const notes: string[] = []
  if (to === "private") {
    const problem = privateExamsProblem(root)
    if (problem) throw new Error(problem)
  } else {
    loadExam(root, id)
    const problems = sourceRuleProblems(JSON.parse(readFileSync(path.join(folder.dir, "sources.json"), "utf8")))
    const leaks = await leaksIn(folder.dir)
    if (problems.length + leaks.length > 0) {
      throw new Error(`Exam ${id} cannot be made public:\n${[...problems, ...leaks].map((line) => `  - ${line}`).join("\n")}`)
    }
  }
  const base = to === "private" ? privateExamsDir(root) : publicExamsDir(root)
  if (!base) throw new Error("The private exams folder is not usable.")
  const target = path.join(base, id)
  if (existsSync(target)) throw new Error(`${target} already exists; nothing was moved.`)
  const wasTracked = folder.where === "public" && trackedByGit(root, folder.dir)

  mkdirSync(base, { recursive: true })
  cpSync(folder.dir, target, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true })
  try {
    const file = path.join(target, "exam.json")
    const json = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>
    json.visibility = to
    writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`)
    if (filesUnder(target).length !== filesUnder(folder.dir).length) throw new Error("The copy has a different number of files.")
    // Read from its new place before the old folder goes: a copy that does not read leaves the exam where it was.
    readExamV2(target, id)
  } catch (error) {
    rmSync(target, { recursive: true, force: true })
    throw error
  }
  rmSync(folder.dir, { recursive: true })
  if (wasTracked) notes.push("The exam's files were committed: commit their removal, and note that earlier commits still hold them.")
  if (to === "public") notes.push("The exam is now in exams/ and not yet committed.")
  return { id, from: folder.where, to, dir: target, notes }
}
