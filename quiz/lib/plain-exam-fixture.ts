import type { FileSet } from "./exam-v2.ts"

// An exam that is not a certification: no certification block, no vendor, no section weights and nothing to read aloud. The exams
// are made up, two of them with different subjects, so nothing a real exam holds is baked into the proof.
export function plainFiles(id: string, subject: string): FileSet {
  return {
    "exam.json": {
      schemaVersion: 2,
      id,
      title: `${subject} basics`,
      description: `A made-up ${subject} exam.`,
      language: "en",
      kind: "school",
      visibility: "public",
      officialSources: "The teacher's own notes.",
      unnumberedLabel: "Notes",
      links: [],
      practice: { questions: 5, minutes: 10 },
    },
    "sections.json": [{ id: "1", title: "One", studySections: ["one"] }, { id: "2", title: "Two", studySections: [] }],
    "sources.json": [{ id: "N", title: "Notes", url: "https://example.com/notes" }],
    "glossary.yaml": "entries:\n  - term: Alpha\n    meaning: The first.\n    source: N\n",
    "scenes.json": [],
    "study.json": { sections: [{ id: "one", title: "One", weight: 100, description: "The first section.", topics: [] }], questions: [] },
    "terms.txt": "Alpha\n",
  }
}

