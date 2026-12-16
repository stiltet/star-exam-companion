import { waitingFor, type Need } from "./capabilities.ts"
import { itemsFromGlossary } from "./round.ts"
import type { ParseResult } from "./sources.ts"

// When an exam has none of the data a feature needs, so its page can say what is missing (components/unfinished-notice.tsx).
// need: questions (Practice, the practice exam), study (Study), glossary (Glossary, Flashcards), scenes (Voice quiz).
export type { Need }

export type Source = {
  study: { sections: unknown[]; questions: unknown[] }
  scenes: Parameters<typeof itemsFromGlossary>[1]
  glossary: ParseResult
}

// The voice scenes the lists really use: those whose terms the glossary has, as itemsFromGlossary decides, so the notice and the lists
// cannot disagree. A glossary that does not parse gives none.
function usableScenes(exam: Source): number {
  return exam.glossary.ok ? itemsFromGlossary(exam.glossary.glossary, exam.scenes).length : 0
}

// True when the exam has none of what this feature needs. Practice and the practice exam draw on the written questions and the usable
// voice scenes together, so questions are missing only when both are.
export function isMissing(need: Need, exam: Source): boolean {
  if (need === "questions") return exam.study.questions.length === 0 && usableScenes(exam) === 0
  if (need === "study") return exam.study.sections.length === 0
  if (need === "scenes") return usableScenes(exam) === 0
  return exam.glossary.ok && exam.glossary.glossary.terms.length === 0
}

// What a feature page says when its content is missing: the exam's own notice if it wrote one, else the capability table's words, so
// no page is left empty and silent. Null when the exam has the content.
export function noticeFor(need: Need, exam: Source & { meta: { homeNotice?: string } }): string | null {
  if (!isMissing(need, exam)) return null
  return exam.meta.homeNotice ?? waitingFor(need)
}
