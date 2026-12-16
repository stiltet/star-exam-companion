import { existsSync, readdirSync, realpathSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

// Where exams live. A public exam is committed in <repo>/exams/<id>/. A private exam is never committed: it lives in
// <private store>/exams/<id>/, beside the private readings, and is found only on the machine that holds the store.

export const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

// The private store holds the readings at <store>/<exam id>/<course> and the private exams at <store>/exams/<id>, so "exams" is not
// an exam id: it would put an exam's readings among the exams.
export const PRIVATE_EXAMS_FOLDER = "exams"

// The one test of whether a name can be an exam: a plain slug that is not the reserved folder. Every place that takes an exam's
// name from a person, a file or a folder listing asks this, so none of them can accept what another refuses.
export function isExamId(id: string): boolean {
  return ID_PATTERN.test(id) && id !== PRIVATE_EXAMS_FOLDER
}

export type Where = "public" | "private"
export type ExamFolder = { id: string; dir: string; where: Where }

// The private store: QUIZ_PRIVATE_DIR, else the operating system's data folder. It holds the private readings too.
export function privateStoreRoot(): string {
  const configured = process.env.QUIZ_PRIVATE_DIR
  if (configured !== undefined && !path.isAbsolute(configured)) {
    throw new Error("QUIZ_PRIVATE_DIR must be an absolute path.")
  }
  if (configured) return path.resolve(configured)
  const base = process.platform === "darwin"
    ? path.join(homedir(), "Library", "Application Support")
    : process.platform === "win32"
      ? process.env.APPDATA || path.join(homedir(), "AppData", "Roaming")
      : process.env.XDG_DATA_HOME || path.join(homedir(), ".local", "share")
  if (!path.isAbsolute(base)) throw new Error("The operating-system data directory must be an absolute path.")
  return path.join(base, "star-exam-companion", "private-reading")
}

export function publicExamsDir(root: string): string {
  return path.join(root, "exams")
}

// The nearest part of a path that exists, resolved through links, with the rest put back: where the path really is.
function physical(target: string): string {
  const rest: string[] = []
  let current = path.resolve(target)
  for (;;) {
    try {
      return path.join(realpathSync(current), ...rest)
    } catch {
      // Not there yet, or not readable: the walk goes on from its parent.
      const parent = path.dirname(current)
      if (parent === current) return path.resolve(target)
      rest.unshift(path.basename(current))
      current = parent
    }
  }
}

function within(parent: string, child: string): boolean {
  const relative = path.relative(parent, child)
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))
}

// Why the private exams folder cannot be used, or null when it can. The static demo never reads private exams, and a store
// inside a repository would put private exams where a commit can reach them.
export function privateExamsProblem(root: string): string | null {
  // The demo build sets NEXT_PUBLIC_DEMO_ROOT, to an empty string when it is served from the site's root: set at all is the demo.
  if (process.env.NEXT_PUBLIC_DEMO_ROOT !== undefined) return "The static demo never reads private exams."
  let store: string
  try {
    store = privateStoreRoot()
  } catch (error) {
    // Reported, not dropped: the message is returned as the reason the private store cannot be used.
    return error instanceof Error ? error.message : "The private store is not usable."
  }
  // The store and its exams folder are each looked up where they really are: either can be a link that leads into a repository.
  for (const where of [physical(store), physical(path.join(store, PRIVATE_EXAMS_FOLDER))]) {
    if (within(physical(root), where)) return "Private exams must be stored outside the repository."
    for (let ancestor = where; ; ancestor = path.dirname(ancestor)) {
      if (existsSync(path.join(ancestor, ".git"))) return "Private exams must be stored outside the repository."
      if (path.dirname(ancestor) === ancestor) break
    }
  }
  return null
}

// The folder that holds private exams, or null when there is none to read (no usable store, or the demo build).
export function privateExamsDir(root: string): string | null {
  if (privateExamsProblem(root) !== null) return null
  return path.join(privateStoreRoot(), "exams")
}

function foldersIn(dir: string, where: Where): ExamFolder[] {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch (error) {
    // Only a folder that is not there means no exams. One that is there and cannot be read (a file, no access, a broken link) is named,
    // so the exams in it are never silently missing from every listing.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return []
    throw new Error(`${dir} cannot be read as a folder of exams: ${error instanceof Error ? error.message : String(error)}`)
  }
  return entries
    .filter((entry) => entry.isDirectory() && isExamId(entry.name) && existsSync(path.join(dir, entry.name, "exam.json")))
    .map((entry) => ({ id: entry.name, dir: path.join(dir, entry.name), where }))
}

// Every exam folder in both roots, public first. An id found in both is listed twice, so the loader can refuse it.
export function examFolders(root: string): ExamFolder[] {
  const privateDir = privateExamsDir(root)
  return [...foldersIn(publicExamsDir(root), "public"), ...(privateDir ? foldersIn(privateDir, "private") : [])]
}

// The folder of an exam: null when no root holds it. An id in both roots is an error, never a choice made quietly.
export function findExamFolder(root: string, id: string): ExamFolder | null {
  if (!isExamId(id)) return null
  const found = examFolders(root).filter((folder) => folder.id === id)
  if (found.length > 1) {
    throw new Error(`Exam ${id} is in both exams/ and the private store: move or remove one of them (pnpm exam:move ${id}).`)
  }
  return found[0] ?? null
}
