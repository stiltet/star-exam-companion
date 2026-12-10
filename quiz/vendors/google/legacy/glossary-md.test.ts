import assert from "node:assert/strict"
import test from "node:test"
import { knownSourceUrl, sourceUrl } from "./glossary-md.ts"

// A glossary row's source is data, so a key that is also a property every object has must not find one.
const INHERITED = ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"]

test("a source key no table row names has no address, whatever the key is called", () => {
  for (const name of INHERITED) {
    assert.equal(knownSourceUrl(name), undefined, name)
    assert.equal(sourceUrl(name), "", name)
    assert.equal(sourceUrl(`${name} p.3`), "", `${name} p.3`)
  }
})

test("a key the table names still gives its address, with or without a page", () => {
  assert.match(sourceUrl("SG"), /^https:\/\//)
  assert.equal(sourceUrl("SG p.8"), sourceUrl("SG"))
  assert.equal(knownSourceUrl("SG"), sourceUrl("SG"))
  assert.equal(sourceUrl("Docs (https://example.com/page)"), "https://example.com/page")
})
