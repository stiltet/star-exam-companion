// pnpm exam:migrate [exam ...]
//
// Upgrades exam folders from format 1 (exam.json with no schemaVersion, glossary.md, sections.md, courses.json) to format 2 where they
// stand. With no name it upgrades every exam in exams/ that is still format 1. The quiz refuses a format 1 folder until this has run.
import { repoRoot } from "../lib/exam.ts"
import { migrateExams } from "../vendors/registry.ts"

try {
  const args = process.argv.slice(2)
  // An option the command does not have is refused, never dropped: with no exam named left over it would upgrade every format 1 exam.
  const unknown = args.find((arg) => arg.startsWith("-"))
  if (unknown) throw new Error(`${unknown} is not an option exam:migrate knows: name the exams to upgrade, or none to upgrade every format 1 exam.`)
  const done = migrateExams(repoRoot(), args)
  for (const { id, migrated } of done) console.log(migrated ? `${id}: upgraded to format 2` : `${id}: already format 2`)
  if (done.length === 0) console.log("No exam is in format 1.")
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
