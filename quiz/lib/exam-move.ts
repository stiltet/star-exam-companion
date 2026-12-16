import { spawnSync } from "node:child_process"
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { checkedParts, indexParts, leakIn } from "./check-static-exams.ts"
import { assertNoPrivateReadingFiles, loadExam } from "./exam.ts"
import { readExamV2 } from "./exam-v2.ts"
import { findExamFolder, privateExamsDir, privateExamsProblem, publicExamsDir, type Where } from "./exam-roots.ts"
import { allPrivateReadings, privateReadingRoot } from "./private-reading.ts"
import { sourcesSchema } from "./exam-schema.ts"

// A licence that says there is none.
const NO_LICENCE = /^(none|no licen[cs]e|unknown|unlicen[cs]ed|n\/a|all rights reserved)\b/i

// The source rule for a public exam (decision D2): every source it cites says what lets it be published, as a licence or as the words
// "own words" when the exam's text is the author's own. Returns what is wrong, one line each; empty when the rule holds.
export function sourceRuleProblems(sources: unknown): string[] {
  const parsed = sourcesSchema.safeParse(sources)
  if (!parsed.success) return parsed.error.issues.map((issue) => `sources.json ${issue.path.join(".") || "(whole file)"}: ${issue.message}`)
  if (parsed.data.length === 0) return ["sources.json lists no source"]
  const found: string[] = []
  for (const source of parsed.data) {
    const licence = source.licence?.trim() ?? ""
    if (!licence) found.push(`source ${source.id} has no licence (write the licence, or "own words" when the text is yours)`)
    else if (NO_LICENCE.test(licence)) found.push(`source ${source.id} has the licence "${licence}", which does not let the text be published (keep the exam private, or write the licence that allows it)`)
  }
  return found
}

// A link is refused, never followed: a link to a file in the private store would carry that file's text into the public folder without the
// leak scan reading it as the exam's own, and a link to a folder would hide a whole tree from the scan.
function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name)
    if (entry.isSymbolicLink()) throw new Error(`The exam folder holds a link (${file}): an exam is made of files, never links, because a link could carry text from outside the folder past the leak check. Replace the link with the file.`)
    return entry.isDirectory() ? filesUnder(file) : [file]
  })
}

// What a move to public must not carry: the private store's path, or text from a private reading, in any of the exam's files.
export async function leaksIn(dir: string): Promise<string[]> {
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

// Every file of a folder is owner-only when it holds a private exam: a copy made from a public folder carries that folder's ordinary
// modes, which on a shared machine let other accounts read it.
function ownerOnly(dir: string): void {
  chmodSync(dir, 0o700)
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name)
    if (entry.isDirectory()) ownerOnly(entryPath)
    else if (!entry.isSymbolicLink()) chmodSync(entryPath, 0o600)
  }
}

// What a move to public must hold of the exact copy that is published: the source rule and the leak checks.
async function publicationProblems(dir: string): Promise<string[]> {
  const problems = sourceRuleProblems(JSON.parse(readFileSync(path.join(dir, "sources.json"), "utf8")))
  return [...problems, ...(await leaksIn(dir))]
}

// Moves an exam between exams/ (public, committed) and the private store (never committed or published), and rewrites its
// visibility to match. The exam is copied to a staging folder beside its destination, and every check (it reads, and for a move to
// public the source rule and the leak checks) runs on that copy, so what is checked is what is published, whatever changes in the old
// folder meanwhile. The copy is then renamed into place and the old folder removed. A failure at any step leaves the exam where it was,
// as one copy, with no staging folder behind. `afterCopy` is for a test: it runs on the staged copy before the checks.
export async function moveExam(root: string, id: string, to: Where, options: { afterCopy?: (staged: string) => void } = {}): Promise<Moved> {
  const folder = findExamFolder(root, id)
  if (!folder) throw new Error(`There is no exam "${id}" to move.`)
  if (folder.where === to) throw new Error(`Exam ${id} is already ${to}.`)
  const notes: string[] = []
  if (to === "private") {
    const problem = privateExamsProblem(root)
    if (problem) throw new Error(problem)
  } else {
    loadExam(root, id)
  }
  const base = to === "private" ? privateExamsDir(root) : publicExamsDir(root)
  if (!base) throw new Error("The private exams folder is not usable.")
  const target = path.join(base, id)
  if (existsSync(target)) throw new Error(`${target} already exists; nothing was moved.`)
  const wasTracked = folder.where === "public" && trackedByGit(root, folder.dir)

  mkdirSync(base, { recursive: true, mode: 0o700 })
  // The private exams folder is closed to other accounts before anything is copied into it, and the copy is made inside a holder folder
  // that is new and its own (mkdtemp makes it 0700), so a folder or a move already there is never touched and an interrupted move leaves
  // nothing readable. The holder's name is no exam id, so no listing reads it as an exam while it is being made.
  if (to === "private") chmodSync(base, 0o700)
  const holder = mkdtempSync(path.join(base, `.moving-${id}-`))
  const staging = path.join(holder, id)
  try {
    cpSync(folder.dir, staging, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true })
    options.afterCopy?.(staging)
    // What the loader refuses in an exam folder is refused in the copy before it is installed, whichever way the exam is moving.
    assertNoPrivateReadingFiles(staging, id)
    const file = path.join(staging, "exam.json")
    const json = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>
    json.visibility = to
    writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`)
    if (filesUnder(staging).length !== filesUnder(folder.dir).length) throw new Error("The copy has a different number of files.")
    // Read from its new shape before the old folder goes: a copy that does not read leaves the exam where it was.
    readExamV2(staging, id)
    if (to === "public") {
      const problems = await publicationProblems(staging)
      if (problems.length > 0) throw new Error(`Exam ${id} cannot be made public:\n${problems.map((line) => `  - ${line}`).join("\n")}`)
    } else {
      chmodSync(base, 0o700)
      ownerOnly(staging)
    }
    // The staging folder is 0700; a public exam keeps the ordinary mode its folder had.
    if (to === "public") chmodSync(staging, statSync(folder.dir).mode & 0o777)
    renameSync(staging, target)
    rmSync(holder, { recursive: true, force: true })
  } catch (error) {
    rmSync(holder, { recursive: true, force: true })
    throw error
  }
  try {
    rmSync(folder.dir, { recursive: true })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    // The old folder still whole: the published copy goes, and the exam is where it was. Part removed: the copy is the whole exam and stays.
    if (existsSync(folder.dir) && filesUnder(folder.dir).length === filesUnder(target).length) {
      rmSync(target, { recursive: true, force: true })
      throw new Error(`${folder.dir} could not be removed (${reason}); nothing was moved.`)
    }
    throw new Error(`${folder.dir} could only be partly removed (${reason}). The whole exam is in ${target}: remove what is left of ${folder.dir}.`)
  }
  if (wasTracked) notes.push("The exam's files were committed: commit their removal, and note that earlier commits still hold them.")
  if (to === "public") notes.push("The exam is now in exams/ and not yet committed.")
  return { id, from: folder.where, to, dir: target, notes }
}
