import { PageShell } from "@/components/organisms/page-shell"
import { Heading } from "@/components/atoms/heading"
import { Text } from "@/components/atoms/text"
import { ActionLink } from "@/components/atoms/button"
import { TextLink } from "@/components/atoms/text-link"
import { activeExam, listExams } from "@/lib/exam"
import { brandingFor } from "@/vendors/registry-data"

// The About page is public: it ships in the static demo. It holds no study plan and no progress figures. Those live on the Progress
// page, on the person's own device. It lists what the app does in the order a visitor meets it.
const FEATURES: { name: string; what: string }[] = [
  { name: "Voice quiz", what: "Answer spoken questions out loud." },
  { name: "Read aloud", what: "Listen to course lessons." },
  { name: "Practice questions", what: "Exam-style questions with explanations." },
  { name: "Test exam", what: "A timed run of the full exam." },
  { name: "Flashcards", what: "Revise the key terms." },
  { name: "Private and offline", what: "Your answers stay on your device." },
]

export default function AboutPage() {
  const branding = brandingFor(activeExam().meta.vendor)
  // The exams this author has passed, from each exam's own file.
  const achievements = listExams().flatMap((exam) => (exam.achievement ? [{ ...exam, achievement: exam.achievement }] : []))
  return (
    <PageShell>
      <>
        <Heading variant="title" placement="mb-3">About</Heading>
        <Text variant="muted" placement="mb-2">
          A free, open-source study companion for {branding.audience}. Learn by listening, answering and revising, on your phone or your computer.
        </Text>
        <Text variant="note" placement="mb-8">{[branding.notOfficial, `Check every answer against ${branding.checkAgainst}.`].filter(Boolean).join(" ")}</Text>

        <section className="mb-8">
          <Heading variant="rule" placement="mb-3">What it does</Heading>
          <ul role="list" className="grid gap-x-6 gap-y-3 sm:grid-cols-2 list-none p-0 m-0">
            {FEATURES.map((feature) => (
              <li key={feature.name}>
                <Text variant="strong">{feature.name}</Text>
                <Text variant="muted">{feature.what}</Text>
              </li>
            ))}
          </ul>
        </section>

        <section className="mb-8">
          <Heading variant="rule" placement="mb-3">Author</Heading>
          <Text variant="muted">
            Built and maintained by <TextLink href="https://github.com/stiltet">Stellan Lindell</TextLink>, who uses it to prepare for {branding.certifications}.
          </Text>
        </section>

        <section className="mb-8">
          <Heading variant="rule" placement="mb-3">Certifications</Heading>
          {achievements.length === 0 && <Text variant="muted">No certifications are listed yet.</Text>}
          {achievements.map((exam) => (
            <div key={exam.id} className="flex flex-wrap items-baseline justify-between gap-x-3">
              <Text variant="strong">{exam.title}</Text>
              <Text variant="note">{`${exam.achievement.issuer} · ${exam.achievement.result}`}</Text>
            </div>
          ))}
        </section>

        <section className="mb-8">
          <Heading variant="rule" placement="mb-3">Open source</Heading>
          <Text variant="muted" placement="mb-3">Released under the MIT licence. Contributions and bug reports are welcome.</Text>
          <div className="flex flex-wrap gap-3 mb-3">
            <ActionLink variant="outlined" href="https://github.com/stiltet/star-exam-companion" newTab>VIEW SOURCE ON GITHUB</ActionLink>
            <ActionLink variant="outlined" href="https://github.com/stiltet/star-exam-companion" newTab>STAR THE PROJECT ON GITHUB</ActionLink>
            <ActionLink variant="outlined" href="https://github.com/stiltet/star-exam-companion/issues" newTab>REPORT AN ISSUE</ActionLink>
          </div>
          <Text variant="note">
            Started as a fork of <TextLink href="https://github.com/ludovicobesana/gail-exam-preparation">gail-exam-preparation</TextLink> by Ludovico Besana, MIT licence.
          </Text>
        </section>
      </>
    </PageShell>
  )
}
