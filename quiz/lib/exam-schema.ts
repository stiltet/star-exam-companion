import { z } from "zod"
import { MAX_DISTRACTORS, MIN_DISTRACTORS } from "./exam-data.ts"

// Exam format v2 (docs/architecture.md, section 3): the schema of each file of an exam folder. The loader and `pnpm exam:check`
// share it, so an error names the file and the place exactly. Version 1 folders (the format before schemaVersion existed) are
// brought to this shape by the migrator in vendors/google/legacy/.

export const SCHEMA_VERSION = 2

const text = z.string().trim().min(1)
const https = text.refine((value) => {
  try {
    return new URL(value).protocol === "https:"
  } catch {
    // Not a URL at all, so it is not an https link.
    return false
  }
}, "must be an https address")
const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "use lower case words joined by hyphens")
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use a date as YYYY-MM-DD")

// exam.json
export const examJsonSchema = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: slug,
  title: text,
  description: text,
  // BCP 47 tag of the language the exam's content is written in.
  language: z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]+)*$/, "use a language tag such as en or en-GB"),
  kind: z.enum(["certification", "course", "school", "notes", "other"]),
  visibility: z.enum(["public", "private"]),
  // What counts as official for this exam's subject (docs: rule 2). The exam's glossary entries and items cite sources of this kind.
  officialSources: text,
  vendor: slug.optional(),
  // The certification the exam prepares for. The generic loader checks the name and the three pages, which the app shows as links; a
  // vendor may add its own fields, checked by the vendor (vendors/<id>/certification.ts).
  certification: z.looseObject({ name: text, examPage: https, examGuide: https, learningPath: https }).optional(),
  // What the app's author achieved on this exam, listed on the About page: who awarded it and the result, such as "Passed October 2026".
  achievement: z.strictObject({ issuer: text, result: text }).optional(),
  keywords: z.array(text).optional(),
  // The Glossary and Flashcards group for a term the exam guide does not number, such as "Study guide".
  unnumberedLabel: text,
  notice: text.optional(),
  homeNotice: text.optional(),
  links: z.array(z.strictObject({ label: text, href: https })),
  // Glossary terms no scene asks, such as a second name for a product that is not a rename.
  notAsked: z.array(text).optional(),
  // The Test exam's length, as the real exam's.
  practice: z.strictObject({ questions: z.number().int().positive(), minutes: z.number().int().positive() }),
})
export type ExamJson = z.infer<typeof examJsonSchema>

// sections.json: the exam's sections, each with the study sections (study.json) that belong to it.
export const sectionsSchema = z
  // No leading zero: "01" and "1" would become the same number and share one row of progress.
  .array(z.strictObject({ id: z.string().regex(/^(?:0|[1-9]\d*)$/, "a section id is a number without a leading zero, until typed sections land"), title: text, weight: z.number().positive().optional(), studySections: z.array(text).default([]) }))
  .min(1)
  .refine((sections) => new Set(sections.map((section) => section.id)).size === sections.length, "a section id repeats")
export type SectionsJson = z.infer<typeof sectionsSchema>

// sources.json: the sources an entry can cite. `id` is the first word of an entry's `source`, such as SG in "SG p.3".
export const sourcesSchema = z
  .array(z.strictObject({ id: text, title: text, url: https, licence: text.optional() }))
  .refine((sources) => new Set(sources.map((source) => source.id)).size === sources.length, "a source id repeats")
export type SourcesJson = z.infer<typeof sourcesSchema>

// glossary.yaml
export const glossarySchema = z.strictObject({
  // The day the whole glossary was last read, row by row, against its sources. Only a full validation changes it.
  validated: day.optional(),
  entries: z.array(
    z.strictObject({
      term: text,
      meaning: text,
      // Exam-guide section numbers; empty for a term the guide does not name.
      guides: z.array(text).default([]),
      source: text,
      // The name the exam guide uses for this entry's product, when it differs from the entry's own term (the "also called" name).
      examNames: z.array(text).default([]),
      // Each pair this entry says a product was renamed from and to.
      renamed: z.array(z.strictObject({ from: text, to: text })).default([]),
    }),
  ),
})
export type GlossaryYaml = z.infer<typeof glossarySchema>

// scenes.json: one decision with one right term and two to five plausible wrong ones.
export const scenesSchema = z.array(
  z.strictObject({
    id: text,
    course: text.optional(),
    correct: text,
    distractors: z.array(text).min(MIN_DISTRACTORS).max(MAX_DISTRACTORS),
    scene: text,
    constraint: text,
    guide: text.optional(),
  }),
)

const studyQa = z.strictObject({ question: text, answer: text, officialSource: text })
const studyTopic = z.strictObject({
  id: text,
  title: text,
  studyQA: z.array(studyQa).optional(),
  concepts: z.array(text).optional(),
  examFocus: text.optional(),
  traps: z.array(text).optional(),
  officialDocs: z.array(z.strictObject({ title: text, url: https })).optional(),
})

// study.json: the study sections and the written questions.
export const studySchema = z.strictObject({
  sections: z.array(z.strictObject({ id: text, title: text, weight: z.number(), description: text, topics: z.array(studyTopic) })),
  questions: z.array(
    z
      .strictObject({
        id: text,
        sectionId: text,
        topicId: text,
        question: text,
        options: z.array(text).min(2),
        correctIndex: z.number().int().min(0),
        explanation: text,
        whyOthersWrong: z.array(text),
        officialDoc: text.optional(),
        difficulty: z.enum(["easy", "medium", "hard"]),
      })
      .refine((question) => question.correctIndex < question.options.length, "correctIndex is past the last option")
      .refine((question) => question.whyOthersWrong.length === question.options.length - 1, "whyOthersWrong must explain each wrong option once"),
  ),
})

// reading.json: where the exam's reading comes from. `source` names the vendor module that reads it.
export const readingSchema = z.looseObject({ source: slug, path: text, bundleBase: text, courses: z.array(z.unknown()).min(1), noReading: z.array(z.unknown()).optional() })

// Every issue of a failed parse, as "file place: message", so a person can find it.
export function describeIssues(file: string, error: z.ZodError): string[] {
  return error.issues.map((issue) => `${file}${issue.path.length ? ` ${issue.path.join(".")}` : ""}: ${issue.message}`)
}
