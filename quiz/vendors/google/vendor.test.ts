import assert from "node:assert/strict"
import test from "node:test"
import { googleVendor } from "./vendor.ts"

// The words and hosts the Google exams show, pinned here, in the vendor's own folder, where Google may be named. The browser tests read the
// same manifest, so a change to a word or a host must change it here too.
test("the Google manifest names Google Skills and its hosts exactly", () => {
  assert.equal(googleVendor.branding.learningSite, "Google Skills")
  assert.equal(googleVendor.branding.readingSource, "Google")
  assert.deepEqual(googleVendor.hosts, ["skills.google", "cloudskillsboost.google", "googleapis.com"])
  assert.ok(googleVendor.hosts.includes("skills.google"), "the course button opens the learning site's host")
})
