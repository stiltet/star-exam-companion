// pnpm exam:move <exam> --private | --public
//
// Moves an exam between exams/ (public, committed) and the private store (never committed or published). A move to public first
// checks the source rule and that no private reading text or store path is in the exam, and refuses on any problem.
import { repoRoot } from "../lib/exam.ts"
import { moveExam } from "../lib/exam-move.ts"

const args = process.argv.slice(2)
const flags = args.filter((arg) => arg.startsWith("--"))
const names = args.filter((arg) => !arg.startsWith("--"))
const to = flags.length === 1 && flags[0] === "--private" ? "private" : flags.length === 1 && flags[0] === "--public" ? "public" : null

try {
  if (names.length !== 1 || to === null) throw new Error("Usage: pnpm exam:move <exam> --private | --public")
  const moved = await moveExam(repoRoot(), names[0], to)
  console.log(`${moved.id}: moved from ${moved.from} to ${moved.to} (${moved.dir})`)
  for (const note of moved.notes) console.log(`  ${note}`)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
