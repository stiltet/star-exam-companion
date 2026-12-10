// pnpm exam:import <file> --id <id> --title <title> --source-title <t> --source-url <https address> --licence <licence or "own words">
//                  [--format csv|markdown] [--kind school] [--language en] [--official <text>] [--public]
//
// Makes an exam from a deck of terms and meanings. CSV: a first row naming the columns term and meaning, and optionally source and
// section (comma, tab or semicolon separated, so a Quizlet or Anki export with a header row works). Markdown: `# Section`, `## Term`,
// the meaning below it, and an optional `Source: ...` line. Every card cites the deck's source, which is mandatory. The exam is private
// unless --public, which needs a licence that lets the text be published. The exam is checked like pnpm exam:check before it is kept.
import { repoRoot } from "../lib/exam.ts"
import { formatOf, importExam, KINDS, type Basics } from "../lib/exam-import.ts"
import { parseFlags } from "../lib/flags.ts"

const USAGE = "Usage: pnpm exam:import <file> --id <id> --title <title> --source-title <title> --source-url <https address> --licence <licence or \"own words\"> [--format csv|markdown] [--kind school] [--language en] [--official <text>] [--public]"

try {
  const flags = parseFlags(process.argv.slice(2), {
    values: ["id", "title", "source-title", "source-url", "licence", "format", "kind", "language", "official"],
    switches: ["public"],
  })
  const [file] = flags.words
  if (flags.words.length !== 1 || file === undefined) throw new Error(USAGE)
  const missing = ["id", "title", "source-title", "source-url", "licence"].filter((name) => !flags.values[name])
  if (missing.length > 0) {
    throw new Error(`Missing ${missing.map((name) => `--${name}`).join(", ")}. An import needs the deck's source (--source-title, --source-url) and its licence, or "own words" when the text is yours.\n${USAGE}`)
  }
  const kind = flags.values.kind ?? "other"
  if (!(KINDS as readonly string[]).includes(kind)) throw new Error(`--kind must be one of ${KINDS.join(", ")}.`)
  const title = flags.values.title as string
  const sourceTitle = flags.values["source-title"] as string
  const basics: Basics = {
    id: flags.values.id as string,
    title,
    language: flags.values.language ?? "en",
    kind: kind as Basics["kind"],
    visibility: flags.switches.has("public") ? "public" : "private",
    officialSources: flags.values.official ?? `The deck's own text: ${sourceTitle}.`,
    description: `${title}, imported from ${sourceTitle}.`,
  }
  const made = await importExam(repoRoot(), {
    basics,
    file,
    format: formatOf(file, flags.values.format),
    deck: { title: sourceTitle, url: flags.values["source-url"] as string, licence: flags.values.licence as string },
  })
  console.log(`${made.id}: imported ${made.terms} terms, ${made.where} (${made.dir})`)
  if (made.where === "private") console.log("It is private: never committed, built or published. Publish it with pnpm exam:move " + made.id + " --public if its licence allows.")
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
