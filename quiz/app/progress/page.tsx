import { PageShell } from "@/components/organisms/page-shell"
import { activeExam, listExams } from "@/lib/exam"
import { writtenPool } from "@/lib/questions"
import { ProgressClient } from "@/components/progress-client"

// Static: the scores are read on the device, from the Mac's copy and the answers not yet sent.
export default function ProgressPage() {
  const exam = activeExam()
  const stats = {
    exam: { id: exam.meta.id, title: exam.meta.title },
    courses: exam.courses.map((course) => ({ id: course.id, title: course.title })),
    exams: listExams(),
    written: writtenPool({ questions: exam.study.questions, sectionOf: exam.meta.sectionOf }),
    sectionOf: exam.meta.sectionOf,
    sections: exam.study.sections.map((s) => ({
      id: s.id,
      title: s.title,
      weight: s.weight,
      topicCount: s.topics.length,
    })),
  }

  return (
    <PageShell variant="snug">
      <>
        <ProgressClient stats={stats} />
      </>
    </PageShell>
  )
}
