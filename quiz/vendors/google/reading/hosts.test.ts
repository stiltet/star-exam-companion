import assert from "node:assert/strict"
import test from "node:test"
import { checkGoogleReading, courseHostsProblem } from "./hosts.ts"

const bundleBase = "https://storage.googleapis.com/sample-bucket"
const coursePath = "https://www.skills.google/paths/1"

test("a course list on Google's bucket and Google Skills has no problem", () => {
  assert.equal(courseHostsProblem(bundleBase, coursePath), null)
  assert.doesNotThrow(() => checkGoogleReading({ path: coursePath, bundleBase }, "sample"))
})

test("a bucket or a path on another host is refused, and the message names both hosts", () => {
  assert.match(courseHostsProblem("https://example.com/bucket", coursePath) ?? "", /bundleBase must be on https:\/\/storage\.googleapis\.com\/ and path on https:\/\/www\.skills\.google\//)
  assert.match(courseHostsProblem(bundleBase, "https://example.com/paths/1") ?? "", /bundleBase must be on/)
  assert.throws(() => checkGoogleReading({ path: coursePath, bundleBase: "https://example.com/bucket" }, "sample"), /Exam sample: reading\.json bundleBase must be on/)
})

test("a reading file with no path or bucket is refused", () => {
  assert.throws(() => checkGoogleReading({ bundleBase }, "sample"), /needs path and bundleBase/)
  assert.throws(() => checkGoogleReading(null, "sample"), /needs path and bundleBase/)
})

test("a host that only begins with an approved host, or reaches it through user info or a port, is refused", () => {
  for (const bad of [
    "https://storage.googleapis.com.evil.example/bucket",
    "https://storage.googleapis.com@evil.example/bucket",
    "https://storage.googleapis.com:8443/bucket",
    "http://storage.googleapis.com/bucket",
  ]) assert.match(courseHostsProblem(bad, coursePath) ?? "", /bundleBase must be on/, bad)
  for (const bad of [
    "https://www.skills.google.evil.example/paths/1",
    "https://www.skills.google@evil.example/paths/1",
    "https://www.skills.google:8443/paths/1",
    "http://www.skills.google/paths/1",
  ]) assert.match(courseHostsProblem(bundleBase, bad) ?? "", /bundleBase must be on/, bad)
})
