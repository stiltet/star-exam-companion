// pnpm exam:new <id> --title <title> [--kind school] [--language en] [--official <what counts as official>]
//
// Makes an empty exam in the private store, ready to fill in (docs/exams.md). It says it is unfinished until it has terms.
// Publish it later with pnpm exam:move <id> --public.
import { repoRoot } from "../lib/exam.ts"
import { KINDS, newExam, type Basics } from "../lib/exam-import.ts"
import { parseFlags } from "../lib/flags.ts"

try {
  const flags = parseFlags(process.argv.slice(2), { values: ["title", "kind", "language", "official"], switches: [] })
  const [id] = flags.words
  const title = flags.values.title
  if (flags.words.length !== 1 || id === undefined || !title) throw new Error("Usage: pnpm exam:new <id> --title <title> [--kind school] [--language en] [--official <text>]")
  const kind = flags.values.kind ?? "other"
  if (!(KINDS as readonly string[]).includes(kind)) throw new Error(`--kind must be one of ${KINDS.join(", ")}.`)
  const basics: Basics = {
    id,
    title,
    language: flags.values.language ?? "en",
    kind: kind as Basics["kind"],
    visibility: "private",
    officialSources: flags.values.official ?? "Not stated yet: say what counts as official for this exam.",
    description: `${title}: a study set.`,
  }
  const made = await newExam(repoRoot(), basics)
  console.log(`${made.id}: made, private (${made.dir})`)
  console.log("Next: add terms to glossary.yaml, then run pnpm exam:check " + made.id)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
