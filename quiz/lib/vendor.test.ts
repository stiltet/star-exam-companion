import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import * as registry from "../vendors/registry.ts"
import { GENERIC_BRANDING, brandingFor, checkReading, vendors } from "../vendors/registry.ts"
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
  for (const name of ["vendorCourseBundle", "cleanLessonText", "splitKnowledgeCheck", "manifestFile", "manifestProblem", "readManifest", "textHash", "knowledgeCheckLink", "reviewUrl", "coursePageUrl"] as const) {
    assert.equal(typeof registry[name], "function", name)
  }
})

// A function of the right name that returns nothing would pass the check above, and the reading page would link to no course.
test("the registry's course link is the vendor's own, built from the course", () => {
  const course = { id: "2", template: "1265", title: "Course two", examId: "sample", provider: "google" as const, bundleBase: "https://files.example/bucket", path: "https://courses.example/paths/7", folder: "T-X/2.0" }
  // The host is the vendor's own and is not named here: the guard above keeps a vendor's hosts inside its folder.
  assert.match(registry.coursePageUrl(course), /^https:\/\/[^/]+\/course_templates\/1265$/)
  assert.notEqual(registry.coursePageUrl(course), registry.coursePageUrl({ ...course, template: "1266" }), "the link follows the course")
})

// The words the pages said before they read them from the manifest, copied from those pages as they stood. A page that says
// something else for the Google exams has changed, and this fails.
const GOOGLE_WORDING_BEFORE = {
  keyword: "Google Cloud",
  audience: "Google Cloud certification exams",
  certifications: "Google Cloud certifications",
  disclaimer: "Not affiliated with, sponsored or endorsed by Google. The Google Cloud name and logo are trademarks of Google LLC.",
  bannerDisclaimer: "Not affiliated with Google",
  notOfficial: "Not an official Google product.",
  checkAgainst: "Google's documentation",
  officialDocs: "official Google docs",
  examGuide: "Google's exam guide",
  documentation: "official Google Cloud documentation",
  noPassingScore: "Google does not publish a passing score.",
  learningSite: "Google Skills",
  readingSource: "Google",
}

test("the Google manifest says what the pages said about Google before they read it from the manifest", () => {
  assert.deepEqual(brandingFor("google"), GOOGLE_WORDING_BEFORE)
})

test("every vendor states every piece of wording the pages read, and only those", () => {
  for (const vendor of vendors) {
    assert.deepEqual(Object.keys(vendor.branding).sort(), Object.keys(GENERIC_BRANDING).sort(), `${vendor.id}: wording keys`)
    for (const [key, value] of Object.entries(vendor.branding)) assert.equal(typeof value, "string", `${vendor.id}: ${key}`)
  }
})

test("an exam that names no vendor, or a vendor that is not registered, gets wording that names no vendor", () => {
  assert.equal(brandingFor(undefined), GENERIC_BRANDING)
  assert.equal(brandingFor("not-a-registered-vendor"), GENERIC_BRANDING)
  for (const vendor of vendors) {
    for (const [key, value] of Object.entries(GENERIC_BRANDING)) {
      assert.ok(!value.toLowerCase().includes(vendor.id), `generic wording ${key} names ${vendor.id}`)
    }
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

test("a vendor called like a property every object has is not a vendor and has no mark", () => {
  for (const name of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
    assert.equal(registry.vendorOf(name), undefined, name)
    assert.equal(registry.brandingFor(name), registry.GENERIC_BRANDING, name)
  }
  // registry-ui.tsx cannot be imported by a test (Node does not load .tsx), so the lookup there must not index an object by the name.
  const source = readFileSync(path.join(quizRoot, "vendors", "registry-ui.tsx"), "utf8")
  assert.match(source, /const LOGOS = new Map</, "the marks are kept in a Map, which has no inherited keys")
  assert.doesNotMatch(source, /LOGOS\[/, "the marks are not looked up by indexing")
})
