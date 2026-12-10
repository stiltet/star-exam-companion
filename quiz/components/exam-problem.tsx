import { Heading } from "@/components/atoms/heading"
import { Text } from "@/components/atoms/text"

// What every page shows when the exam chosen on the Progress page cannot be served: which exam was asked for and what is wrong
// with it, in the words of selectedExamProblem. No other exam is shown in its place. The header is left out, because it reads the exam.
export function ExamProblem({ problem }: { problem: string }) {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 py-8">
      <Heading variant="page">THIS EXAM CANNOT BE SHOWN</Heading>
      <Text variant="warning" role="alert">{problem}</Text>
      <Text variant="muted">Repair the exam, or remove active-exam.json from the quiz folder to go back to the default exam.</Text>
    </main>
  )
}
