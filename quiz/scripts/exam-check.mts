// pnpm exam:check [exam]
//
// Checks every rule an exam follows (docs/exams.md) and names each problem, one line each. With no name it checks every exam on the
// server, public and private. A public exam is also held to the source rule: every source says what lets it be published. Exit 1 on any problem.
import { repoRoot } from "../lib/exam.ts"
import { checkExams } from "../lib/exam-check.ts"
import { parseFlags } from "../lib/flags.ts"
import { readingFileProblem } from "../vendors/registry.ts"

try {
  const { words } = parseFlags(process.argv.slice(2), { values: [], switches: [] })
  if (words.length > 1) throw new Error("Usage: pnpm exam:check [exam]")
  const results = await checkExams(repoRoot(), words[0])
  if (results.length === 0) console.log("No exam found.")
  let failed = 0
  for (const result of results) {
    // The reading file is held to the rules of the vendor it names, which only the vendor knows.
    const reading = readingFileProblem(result.dir, result.id)
    if (reading !== null) result.problems.push(reading)
    if (result.problems.length === 0) {
      console.log(`${result.id} (${result.where}): ok, ${result.facts}`)
      continue
    }
    failed += 1
    console.log(`${result.id} (${result.where}): ${result.problems.length} problem${result.problems.length === 1 ? "" : "s"}`)
    for (const problem of result.problems) console.log(`  - ${problem}`)
  }
  if (failed > 0) process.exit(1)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
