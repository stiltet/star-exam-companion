// Saving the planned read marks to an exam's scores file. Kept apart from the pure rules in read-marks.ts because it reads and appends a file.
import { appendFileSync } from "node:fs"
import { readScores } from "../../../lib/load.ts"
import { readAnswer, readAt } from "../../../lib/read-marks.ts"
import { type CourseMarks } from "./read-marks-plan.ts"
import { storeAnswers } from "../../../lib/score.ts"

// Appends one `reading` line per planned page, with `now` as its moment, and returns how many were written. The file is read again here,
// with no await between that read and the append, so a page the quiz saved as read while the courses were loading is left as it was (its
// own time stays) instead of being stamped a second time. That holds inside this process only (no await between the read and the append);
// the quiz server is another process, so the README and the skill say to run the fetch while the quiz is not saving answers. Storing
// goes through the quiz's own `storeAnswers`, which dates and sessions each line.
export function saveVideoMarks(file: string, plan: readonly CourseMarks[], now: Date, newId: () => string): number {
  const existing = readScores(file).lines
  const answers = plan.flatMap((entry) =>
    entry.marked.filter((page) => readAt(existing, `${entry.course}/${page}`) === null).map((page) => readAnswer(entry.course, page, now, newId())),
  )
  const stored = storeAnswers(existing, answers)
  if (stored.lines.length > 0) appendFileSync(file, stored.lines.map((line) => `${JSON.stringify(line)}\n`).join(""), { mode: 0o600 })
  return stored.lines.length
}
