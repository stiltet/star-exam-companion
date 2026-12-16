import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"

// No exam-specific value outside exams/ (the 2 Dec rule, extended by decision A: "every feature is exam agnostic"). The values are read
// from the exams themselves, so a new exam is covered the day it is added: its title, certification name, official pages, learning
// path, links and course titles. A feature that names one exam, or copies its pages, is found here, with the file and the value.
// Scope: production source (app, components, hooks, lib, scripts, vendors and the public scripts), not tests, their helpers or e2e, and
// not the format 1 migrator in vendors/google/legacy/, which exists to read the old folders of the first exam and goes with them.
// The exam ids are not checked yet: the default exam's id is one constant (lib/scope.ts), which waits for the owner's decision Q46.
const repo = path.join(import.meta.dirname, "..", "..")
const MIN_LENGTH = 8

type Values = Map<string, string>

function examValues(examsDir: string): Values {
  const found: Values = new Map()
  if (!existsSync(examsDir)) return found
  for (const entry of readdirSync(examsDir, { withFileTypes: true })) {
    const dir = path.join(examsDir, entry.name)
    if (!entry.isDirectory() || !existsSync(path.join(dir, "exam.json"))) continue
    const add = (value: unknown, what: string) => {
      if (typeof value === "string" && value.trim().length >= MIN_LENGTH) found.set(value.trim(), `${entry.name}: ${what}`)
    }
    const meta = JSON.parse(readFileSync(path.join(dir, "exam.json"), "utf8")) as {
      title?: unknown
      certification?: Record<string, unknown>
      links?: { href?: unknown }[]
    }
    add(meta.title, "title")
    for (const [key, value] of Object.entries(meta.certification ?? {})) add(value, `certification ${key}`)
    for (const link of meta.links ?? []) add(link.href, "link")
    if (existsSync(path.join(dir, "reading.json"))) {
      const reading = JSON.parse(readFileSync(path.join(dir, "reading.json"), "utf8")) as { courses?: { title?: unknown }[] }
      for (const course of reading.courses ?? []) add(course.title, "course title")
    }
  }
  return found
}

function valuesIn(text: string, values: Values): string[] {
  return [...values].filter(([value]) => text.includes(value)).map(([value, what]) => `${JSON.stringify(value)} (${what})`)
}

const SKIPPED_FOLDERS = new Set(["node_modules", ".next", "e2e", "legacy"])
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith(".") || SKIPPED_FOLDERS.has(entry.name)) return []
    const file = path.join(dir, entry.name)
    return entry.isDirectory() ? sourceFiles(file) : [file]
  })
}
const production = (file: string) => /\.(ts|tsx|mts|css|sh)$/.test(file) && !/\.test\.|(^|\/)test-[a-z-]+\.ts$/.test(file.split(path.sep).join("/"))

test("no production source outside exams/ names a title, page, link or course of an exam", () => {
  const values = examValues(path.join(repo, "exams"))
  assert.ok(values.size >= 10, "the exams under exams/ give values to look for")
  const folders = ["app", "components", "hooks", "lib", "scripts", "vendors"].map((name) => path.join(repo, "quiz", name)).filter(existsSync)
  const files = [...folders.flatMap(sourceFiles), ...sourceFiles(path.join(repo, "scripts"))].filter(production)
  assert.ok(files.length > 100)
  const hits = files.flatMap((file) => valuesIn(readFileSync(file, "utf8"), values).map((hit) => `${path.relative(repo, file)}: ${hit}`))
  assert.deepEqual(hits, [])
})

test("the check finds an exam's values in any text, from any exam in the folder", () => {
  const scratch = mkdtempSync(path.join(tmpdir(), "exam-values-"))
  try {
    for (const [id, title, page] of [["maths", "Maths for beginners", "https://example.com/maths/exam"], ["history", "History of the world", "https://example.com/history/path"]] as const) {
      mkdirSync(path.join(scratch, id))
      writeFileSync(path.join(scratch, id, "exam.json"), JSON.stringify({ title, certification: { name: `${title} certificate`, examPage: page }, links: [{ href: `${page}/links` }] }))
    }
    writeFileSync(path.join(scratch, "history", "reading.json"), JSON.stringify({ courses: [{ title: "The long wars" }, { title: "Short" }] }))
    const values = examValues(scratch)
    assert.deepEqual([...values.keys()].sort(), [
      "History of the world",
      "History of the world certificate",
      "Maths for beginners",
      "Maths for beginners certificate",
      "The long wars",
      "https://example.com/history/path",
      "https://example.com/history/path/links",
      "https://example.com/maths/exam",
      "https://example.com/maths/exam/links",
    ])
    assert.deepEqual(valuesIn("const heading = 'Maths for beginners'", values), ['"Maths for beginners" (maths: title)'])
    assert.deepEqual(valuesIn("nothing of an exam here", values), [])
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
})
