// pnpm exam:migrate [exam ...]    or    pnpm exam:migrate <exam> ... --licence="<text>"
//
// Upgrades exam folders from format 1 (exam.json with no schemaVersion, glossary.md, sections.md, courses.json) to format 2 where they
// stand. With no name it upgrades every exam in exams/ that is still format 1. The quiz refuses a format 1 folder until this has run.
// The sources of a migrated exam carry no licence unless --licence says one: only the author knows what lets the text be published.
import { repoRoot } from "../lib/exam.ts"
import { migrateReport, parseMigrateArgs } from "../lib/migrate-cli.ts"
import { migrateExams } from "../vendors/registry.ts"

try {
  const { licence, exams } = parseMigrateArgs(process.argv.slice(2))
  const done = migrateExams(repoRoot(), exams, licence)
  for (const line of migrateReport(done, licence)) console.log(line)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
