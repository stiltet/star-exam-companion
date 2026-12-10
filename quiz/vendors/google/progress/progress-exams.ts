// The exams `pnpm progress:fetch` can read: every exam folder, public or private, whose exam.json names a learning path on Google Skills. Only the id,
// the title and the path number are read, so nothing here knows an exam. An exam with no usable learning path is listed as skipped.
import { existsSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { examFolders, publicExamsDir } from "../../../lib/exam-roots.ts"
import { skillsHost } from "./progress-settings.ts"

export type ProgressExam = { id: string; title: string; path: number }

// The number in a learning path address such as https://host/paths/123. Null when the address is not a path address.
// The address must be on the Skills site itself, because the fetch rebuilds it there: a path number from another host would read another path.
export function pathNumber(learningPath: unknown, siteHost: string = skillsHost()): number | null {
  if (typeof learningPath !== "string") return null
  let url: URL
  try {
    url = new URL(learningPath)
  } catch {
    // Not an address at all: null says so, and the caller names the exam as skipped, so the parse error adds nothing.
    return null
  }
  if (url.host !== siteHost) return null
  const match = /^\/paths\/(\d+)\/?$/.exec(url.pathname)
  return match ? Number(match[1]) : null
}

export function progressExams(root: string, siteHost: string = skillsHost()): { exams: ProgressExam[]; skipped: string[] } {
  const exams: ProgressExam[] = []
  const skipped: string[] = []
  // Public and private exams alike: a private exam's progress is the learner's own too. Only ids and counts leave it.
  // A folder of exams/ with no exam.json is named as skipped, as before; a private store holds only what the owner put there.
  if (existsSync(publicExamsDir(root))) {
    for (const entry of readdirSync(publicExamsDir(root), { withFileTypes: true })) {
      if (entry.isDirectory() && !existsSync(path.join(publicExamsDir(root), entry.name, "exam.json"))) skipped.push(entry.name)
    }
  }
  for (const entry of examFolders(root)) {
    try {
      const meta = JSON.parse(readFileSync(path.join(entry.dir, "exam.json"), "utf8")) as Record<string, unknown>
      // The learning path is in the exam's certification block (format 2).
      const number = pathNumber((meta.certification as { learningPath?: unknown } | undefined)?.learningPath, siteHost)
      if (meta.id !== entry.id || number === null) {
        skipped.push(entry.id)
        continue
      }
      exams.push({ id: entry.id, title: typeof meta.title === "string" ? meta.title : entry.id, path: number })
    } catch {
      // A folder with no readable exam.json is not an exam: it is named as skipped in the run's output, which is the report of it.
      skipped.push(entry.id)
    }
  }
  exams.sort((a, b) => a.id.localeCompare(b.id))
  return { exams, skipped: skipped.sort() }
}
