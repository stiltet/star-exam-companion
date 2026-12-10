// The shapes of an exam's study.json. The content lives in exams/<id>/study.json (see exam.ts).

export type StudyQA = { question: string; answer: string; officialSource: string }

export type StudyTopic = {
  id: string
  title: string
  studyQA?: StudyQA[]
  concepts?: string[]
  examFocus?: string
  traps?: string[]
  officialDocs?: { title: string; url: string }[]
}

export type StudySection = {
  id: string
  title: string
  weight: number
  description: string
  topics: StudyTopic[]
}

export type Question = {
  id: string
  sectionId: string
  topicId: string
  question: string
  options: string[]
  correctIndex: number
  explanation: string
  whyOthersWrong: string[]
  officialDoc?: string
  difficulty: "easy" | "medium" | "hard"
}

// A voice scene has one right term and between MIN_DISTRACTORS and MAX_DISTRACTORS wrong ones, so two to five wrong options. An option
// takes a letter, so a question never has more than MAX_OPTIONS of them.
export const MIN_DISTRACTORS = 2
export const MAX_DISTRACTORS = 5
export const MAX_OPTIONS = 26
