import type { Glossary, ParseResult, Rename, Term } from "../../../lib/sources.ts"

// Format v1 kept an exam's glossary as a Markdown table, read here, and named each source by a short key whose address this table
// holds. Both are the v1 reader's and the migrator's alone: a v2 exam keeps its glossary in glossary.yaml and its sources in sources.json.

export const SOURCE_URLS: Record<string, string> = {
  SG: "https://services.google.com/fh/files/misc/generative_ai_leader_study_guide_english.pdf",
  EG: "https://services.google.com/fh/files/misc/generative_ai_leader_exam_guide_english.pdf",
  MLG: "https://developers.google.com/machine-learning/glossary/generative",
  IAM: "https://docs.cloud.google.com/iam/docs/overview",
  "IAM security": "https://docs.cloud.google.com/iam/docs/using-iam-securely",
  "NLP page": "https://cloud.google.com/learn/what-is-natural-language-processing",
  Course: "https://www.skills.google/course_templates/541",
  "Product page": "https://cloud.google.com/vertex-ai",
}

// The address a key names, or undefined. The key is a glossary row's own text, so only the table's own keys count: "constructor"
// and "toString" are properties of every object and must not find one.
export function knownSourceUrl(key: string): string | undefined {
  return Object.hasOwn(SOURCE_URLS, key) ? SOURCE_URLS[key] : undefined
}

export function sourceUrl(source: string): string {
  const link = source.match(/\((https?:\/\/[^)]+)\)/)
  if (link?.[1]) return link[1]
  // "SG p.8" and "SG p.5–6" name the study guide and a page: the key is the first word, so the page does not hide the address.
  const key = (source.split(",")[0]?.trim() ?? "").replace(/\s+p\..*$/, "")
  return knownSourceUrl(key) ?? ""
}

export function parseGlossary(markdown: string): ParseResult {
  const terms: Term[] = []
  const renames: Rename[] = []
  const examNames = new Set<string>()
  for (const line of markdown.split("\n")) {
    if (!line.startsWith("| ")) continue
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim())
    if (cells.length < 4) continue
    const [term, meaning, guide, source] = cells
    if (!term || term === "Term" || term.startsWith("---")) continue
    if (meaning.includes("**Renamed:**")) {
      const markers = [...meaning.matchAll(/\*\*Renamed:\*\*\s*([^*]+?)(?:\. |$)/g)]
      if (markers.length === 0) return { ok: false, row: term, error: "Renamed marker cannot be read" }
      for (const marker of markers) {
        const pair = /^(.+?) => (.+)$/.exec((marker[1] ?? "").trim().replace(/\.$/, ""))
        if (!pair?.[1] || !pair[2]) return { ok: false, row: term, error: "Renamed marker cannot be read" }
        renames.push({ oldName: pair[1].trim(), newName: pair[2].trim() })
      }
    }
    for (const marker of meaning.matchAll(/\*\*Exam guide:\*\*\s*([^*]+?)\.(?:\s|$)/g)) {
      if (marker[1]) examNames.add(marker[1].trim())
    }
    terms.push({
      term,
      meaning: meaning.replace(/\s*\*\*Renamed:\*\*.*$/g, "").trim(),
      guides: (guide ?? "").split(",").map((part) => part.trim()).filter((part) => part && part !== "—"),
      source: source ?? "",
      sourceUrl: sourceUrl(source ?? ""),
    })
  }
  const checked = markdown.match(/Validated against Google docs: (\d{4}-\d{2}-\d{2})/)
  const seen = new Set<string>()
  return {
    ok: true,
    glossary: {
      terms,
      renames: renames.filter((pair) => {
        const key = `${pair.oldName} => ${pair.newName}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      }),
      examNames: [...examNames],
      namesChecked: checked?.[1] ?? null,
    },
  }
}
