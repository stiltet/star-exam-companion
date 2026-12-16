import assert from "node:assert/strict"
import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import test from "node:test"

// The import direction of docs/architecture.md, section 1, read from the real import graph (decision Q30: a small hand-written
// test, no dependency). Each rule names the layer that may not import another; a failure prints the file, the import and the rule.
//
// Layers by place: vendors/registry*, vendors/<id>/, app + components + hooks, scripts, and lib, where the files the architecture
// names as core or adapters are told apart by name. The rules below are the ones today's code meets in full; a rule the code does
// not yet meet is not written here as an exception, it waits in the plan for the owner's decision.
const quizRoot = path.join(import.meta.dirname, "..")

export type Layer = "core" | "adapter" | "lib" | "vendor" | "registry" | "app" | "scripts"

// docs/architecture.md, "Where today's quiz/lib goes".
const CORE = new Set(["learn", "round", "score", "questions", "exam-data", "page-id", "sources", "capabilities"])
const ADAPTERS = new Set(["pdf-text", "private-reading", "reading-provider", "say", "night", "night-build"])

export function layerOf(file: string): Layer | null {
  const rel = file.split(path.sep).join("/")
  if (/^vendors\/registry(-(ui|data))?\.tsx?$/.test(rel)) return "registry"
  if (rel.startsWith("vendors/")) return "vendor"
  if (/^(app|components|hooks)\//.test(rel)) return "app"
  if (rel.startsWith("scripts/")) return "scripts"
  if (rel.startsWith("lib/")) {
    const name = path.basename(rel).split(".")[0]
    if (CORE.has(name)) return "core"
    if (ADAPTERS.has(name)) return "adapter"
    return "lib"
  }
  return null
}

export type Import = { spec: string; typeOnly: boolean }

// Static imports, re-exports and dynamic import() calls. `import type` and `export type ... from` are erased by the compiler.
export function importsOf(text: string): Import[] {
  const found: Import[] = []
  const pattern = /(?:^|\n)\s*(?:import|export)\s+(type\s+)?(?:[^"'`;]*?\sfrom\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g
  for (const match of text.matchAll(pattern)) {
    if (match[3]) found.push({ spec: match[3], typeOnly: false })
    else found.push({ spec: match[2], typeOnly: Boolean(match[1]) })
  }
  return found
}

// A repository-relative path without extension for an import of `file`, or null for a package or a node: module.
export function resolveImport(file: string, spec: string): string | null {
  let target: string
  if (spec.startsWith("@/")) target = spec.slice(2)
  else if (spec.startsWith(".")) target = path.posix.normalize(path.posix.join(path.posix.dirname(file.split(path.sep).join("/")), spec))
  else return null
  return target.replace(/\.(tsx?|mts)$/, "")
}

type Rule = { name: string; breaks: (from: Layer, to: Layer, typeOnly: boolean, fromFile: string, toFile: string) => boolean }

const vendorOf = (file: string) => file.split("/")[1]

const RULES: Rule[] = [
  { name: "a vendor never imports the app, the registry or the scripts", breaks: (from, to) => from === "vendor" && (to === "app" || to === "registry" || to === "scripts") },
  { name: "a vendor never imports another vendor", breaks: (from, to, _t, fromFile, toFile) => from === "vendor" && to === "vendor" && vendorOf(fromFile) !== vendorOf(toFile) },
  { name: "shared lib code never imports the app, the scripts or a vendor", breaks: (from, to) => (from === "lib" || from === "core") && (to === "app" || to === "scripts" || to === "vendor") },
  { name: "the app reaches a vendor only through the registry", breaks: (from, to) => from === "app" && to === "vendor" },
  { name: "the app never imports the scripts", breaks: (from, to) => from === "app" && to === "scripts" },
  { name: "nothing in lib or core imports the registry, and the registry imports neither the app nor the scripts", breaks: (from, to) => (from === "registry" && (to === "app" || to === "scripts")) || ((from === "lib" || from === "core") && to === "registry") },
  { name: "core imports only core at run time (a type import is erased, so it may name any lib type)", breaks: (from, to, typeOnly) => from === "core" && !typeOnly && to !== "core" },
  { name: "an adapter never imports the app, the scripts or a vendor", breaks: (from, to) => from === "adapter" && (to === "app" || to === "scripts" || to === "vendor") },
]

export type Edge = { file: string; spec: string; from: Layer; to: Layer; typeOnly: boolean; target: string }

export function violations(edges: Edge[]): string[] {
  const out: string[] = []
  for (const edge of edges) {
    for (const rule of RULES) {
      if (rule.breaks(edge.from, edge.to, edge.typeOnly, edge.file, edge.target)) out.push(`${edge.file} imports "${edge.spec}" (${edge.from} -> ${edge.to}): ${rule.name}`)
    }
  }
  return out
}

function sourceFiles(root: string): string[] {
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry.startsWith(".")) continue
      const file = path.join(dir, entry)
      if (statSync(file).isDirectory()) walk(file)
      else if (/\.(ts|tsx|mts)$/.test(entry) && !/\.(test|spec)\.(ts|tsx|mts)$/.test(entry)) files.push(path.relative(quizRoot, file))
    }
  }
  for (const folder of ["lib", "app", "components", "hooks", "vendors", "scripts"]) walk(path.join(root, folder))
  return files
}

function realEdges(): Edge[] {
  const edges: Edge[] = []
  for (const file of sourceFiles(quizRoot)) {
    const from = layerOf(file)
    if (!from) continue
    for (const { spec, typeOnly } of importsOf(readFileSync(path.join(quizRoot, file), "utf8"))) {
      const target = resolveImport(file, spec)
      if (!target) continue
      const to = layerOf(`${target}.ts`)
      if (to) edges.push({ file, spec, from, to, typeOnly, target })
    }
  }
  return edges
}

test("the layers of the code import one way, as docs/architecture.md says", () => {
  const edges = realEdges()
  assert.ok(edges.length > 300, "the import graph was read")
  assert.deepEqual(violations(edges), [])
})

test("every file under the layer folders belongs to a layer", () => {
  assert.deepEqual(sourceFiles(quizRoot).filter((file) => layerOf(file) === null), [])
})

test("the layer of a file follows its place and, in lib, its name", () => {
  assert.equal(layerOf("vendors/registry.ts"), "registry")
  assert.equal(layerOf("vendors/registry-ui.tsx"), "registry")
  assert.equal(layerOf("vendors/registry-data.ts"), "registry")
  assert.equal(layerOf("vendors/google/reading/rise.ts"), "vendor")
  assert.equal(layerOf("app/read/page.tsx"), "app")
  assert.equal(layerOf("components/atoms/button.tsx"), "app")
  assert.equal(layerOf("scripts/reading-crawl.mts"), "scripts")
  assert.equal(layerOf("lib/round.ts"), "core")
  assert.equal(layerOf("lib/say.ts"), "adapter")
  assert.equal(layerOf("lib/exam.ts"), "lib")
  assert.equal(layerOf("package.json"), null)
})

test("imports are found in every form and a type import is told apart", () => {
  const text = [
    'import a from "./a.ts"',
    'import { b, type C } from "@/lib/b"',
    'import type { D } from "../lib/d.ts"',
    'export { e } from "./e.ts"',
    'export type { F } from "./f.ts"',
    'import "./side.ts"',
    'const g = await import("./g.ts")',
    'const notAnImport = "from ./nope"',
  ].join("\n")
  assert.deepEqual(importsOf(text), [
    { spec: "./a.ts", typeOnly: false },
    { spec: "@/lib/b", typeOnly: false },
    { spec: "../lib/d.ts", typeOnly: true },
    { spec: "./e.ts", typeOnly: false },
    { spec: "./f.ts", typeOnly: true },
    { spec: "./side.ts", typeOnly: false },
    { spec: "./g.ts", typeOnly: false },
  ])
})

test("an import is resolved against the importing file, and packages are left alone", () => {
  assert.equal(resolveImport("vendors/google/reading/rise.ts", "../../registry.ts"), "vendors/registry")
  assert.equal(resolveImport("app/page.tsx", "@/vendors/registry"), "vendors/registry")
  assert.equal(resolveImport("lib/round.ts", "./learn.ts"), "lib/learn")
  assert.equal(resolveImport("lib/round.ts", "node:fs"), null)
  assert.equal(resolveImport("lib/round.ts", "react"), null)
})

test("each way of breaking the direction is caught, naming the file, the import and the rule", () => {
  const edge = (file: string, spec: string, typeOnly = false): Edge => {
    const target = resolveImport(file, spec) as string
    return { file, spec, from: layerOf(file) as Layer, to: layerOf(`${target}.ts`) as Layer, typeOnly, target }
  }
  const caught = (file: string, spec: string, typeOnly = false) => violations([edge(file, spec, typeOnly)])
  assert.equal(caught("app/page.tsx", "@/vendors/google/branding/logo").length, 1)
  assert.equal(caught("app/page.tsx", "@/vendors/registry").length, 0)
  assert.equal(caught("lib/exam.ts", "../vendors/registry.ts").length, 1)
  assert.equal(caught("lib/exam.ts", "../app/page.tsx").length, 1)
  assert.equal(caught("vendors/google/reading/rise.ts", "../../../app/page.tsx").length, 1)
  assert.equal(caught("vendors/google/reading/rise.ts", "../../registry.ts").length, 1)
  assert.equal(caught("vendors/google/reading/rise.ts", "../../aws/vendor.ts").length, 1)
  assert.equal(caught("vendors/google/reading/rise.ts", "../progress/progress-cards.ts").length, 0)
  assert.equal(caught("lib/round.ts", "./exam.ts").length, 1)
  assert.equal(caught("lib/round.ts", "./exam.ts", true).length, 0)
  assert.equal(caught("lib/round.ts", "./learn.ts").length, 0)
  assert.equal(caught("lib/say.ts", "../scripts/reading-crawl.mts").length, 1)
  assert.match(caught("app/page.tsx", "@/vendors/google/vendor")[0], /^app\/page\.tsx imports "@\/vendors\/google\/vendor" \(app -> vendor\): the app reaches a vendor only through the registry$/)
})
