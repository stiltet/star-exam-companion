import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import * as registry from "../vendors/registry.ts"
import { checkReading, vendors } from "../vendors/registry.ts"
import { listExams } from "./exam.ts"
import { testRoot } from "./test-exam.ts"
import type { VendorPort } from "./vendor.ts"

// The vendor registry: the one list of vendors, and the way the app reaches a vendor's code.
const quizRoot = path.join(import.meta.dirname, "..")
const vendorsDir = path.join(quizRoot, "vendors")
const knownPorts: readonly VendorPort[] = ["reading", "progress", "branding"]

test("every vendor manifest says who the vendor is and what it supplies", () => {
  assert.ok(vendors.length > 0)
  for (const vendor of vendors) {
    assert.match(vendor.id, /^[a-z][a-z0-9-]*$/, `vendor id ${vendor.id}`)
    assert.ok(vendor.name.trim(), `${vendor.id} has a name`)
    assert.ok(vendor.ports.length > 0, `${vendor.id} supplies something`)
    for (const port of vendor.ports) assert.ok(knownPorts.includes(port), `${vendor.id}: unknown port ${port}`)
    assert.ok(vendor.hosts.length > 0, `${vendor.id} lists its hosts`)
    for (const host of vendor.hosts) assert.match(host, /^[a-z0-9.-]+\.[a-z]+$/, `${vendor.id}: host ${host}`)
    assert.match(vendor.brandGuidelines, /^https:\/\//, `${vendor.id} links its brand guidelines`)
  }
})

test("vendor ids are unique", () => {
  const ids = vendors.map((vendor) => vendor.id)
  assert.deepEqual([...new Set(ids)].sort(), [...ids].sort())
})

test("every vendor folder is registered, and every registered vendor has its folder and manifest", () => {
  const folders = readdirSync(vendorsDir).filter((entry) => statSync(path.join(vendorsDir, entry)).isDirectory())
  assert.deepEqual([...folders].sort(), vendors.map((vendor) => vendor.id).sort())
  for (const vendor of vendors) assert.ok(existsSync(path.join(vendorsDir, vendor.id, "vendor.ts")), `${vendor.id}/vendor.ts`)
})

test("a vendor that supplies a port has the folder for it", () => {
  for (const vendor of vendors) {
    for (const port of vendor.ports) {
      assert.ok(existsSync(path.join(vendorsDir, vendor.id, port)), `${vendor.id} says it supplies ${port}`)
    }
  }
})

test("the registry hands the app the vendor's reading functions", () => {
  for (const name of ["vendorCourseBundle", "cleanLessonText", "splitKnowledgeCheck", "manifestFile", "manifestProblem", "readManifest", "textHash", "knowledgeCheckLink", "reviewUrl"] as const) {
    assert.equal(typeof registry[name], "function", name)
  }
})

test("every exam that reads aloud passes the check of the vendor its reading file names", () => {
  let checked = 0
  for (const { id } of listExams(testRoot)) {
    const file = path.join(testRoot, "exams", id, "reading.json")
    if (!existsSync(file)) continue
    assert.doesNotThrow(() => checkReading(JSON.parse(readFileSync(file, "utf8")), id), id)
    checked++
  }
  assert.ok(checked > 0, "at least one exam reads aloud")
})
