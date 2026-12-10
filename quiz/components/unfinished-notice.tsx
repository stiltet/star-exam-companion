import { Text } from "@/components/atoms/text"
import { activeExam } from "@/lib/exam"
import { noticeFor, type Need } from "@/lib/unfinished"

// On a feature page whose data the exam has not written yet, the exam's own notice (homeNotice in exam.json) or, when it wrote none,
// the capability table's words, so the page says what is missing instead of showing an empty list or a button that starts nothing.
// An exam with the data shows nothing. The rule is in lib/unfinished.ts.
export function UnfinishedNotice({ need, placement = "mb-6" }: { need: Need; placement?: string }) {
  const exam = activeExam()
  const notice = noticeFor(need, exam)
  if (!notice) return null
  return <Text variant="warning" role="status" placement={placement} testId="unfinished-notice">{notice}</Text>
}
