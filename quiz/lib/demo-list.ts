import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { ID_PATTERN, PRIVATE_EXAMS_FOLDER } from "./exam-roots.ts"

// The list of exams the static demo links between, as the build hands it to every exam's build in NEXT_PUBLIC_DEMO_EXAMS: "id=Title" pairs
// joined by ";". A title is percent-encoded, so any title (one with a semicolon or an equals sign too) reaches the page as it was written;
// quiz/lib/static-demo.ts reads it back. Only the exams of exams/ that say they are public are listed, under the same id rule the app applies:
// the demo never sees a private exam.
export function demoExamList(examsDir: string): string {
  const pairs: string[] = []
  for (const entry of readdirSync(examsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || !ID_PATTERN.test(entry.name) || entry.name === PRIVATE_EXAMS_FOLDER) continue
    const file = path.join(examsDir, entry.name, "exam.json")
    if (!existsSync(file)) continue
    let json: { id?: unknown; title?: unknown; visibility?: unknown }
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, "utf8"))
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not an object")
      json = parsed as { id?: unknown; title?: unknown; visibility?: unknown }
    } catch {
      // Rethrown with the file's name: a bare syntax error, or the type error of a file holding null, would not say which exam it is.
      throw new Error(`exams/${entry.name}/exam.json is not valid JSON`)
    }
    if (json.visibility !== "public") continue
    // The app refuses an exam whose exam.json id is not its folder's name, so the demo never links to one.
    if (json.id !== entry.name) throw new Error(`exams/${entry.name}/exam.json has id "${String(json.id)}", but the folder is "${entry.name}"`)
    const title = json.title
    if (typeof title !== "string" || title === "") throw new Error(`exams/${entry.name}/exam.json has no title`)
    pairs.push(`${entry.name}=${encodeURIComponent(title)}`)
  }
  return pairs.join(";")
}

// Run as a script (the build does) it prints the list; imported (by a test) it only offers the function.
if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.stdout.write(demoExamList(path.resolve(process.argv[2] ?? "exams")))
  } catch (error) {
    // Reported on stderr with a failing exit code: the build script stops on it.
    process.stderr.write(`${error instanceof Error ? error.message : "unknown error"}\n`)
    process.exitCode = 1
  }
}
