import assert from "node:assert/strict"
import test from "node:test"
import { isRefusedNavigation } from "./progress-guard.ts"

const site = "skills.example.test"
const allowedPath = "/paths/111"
const refused = (url: string, topLevel: boolean, path = allowedPath): boolean => isRefusedNavigation({ url, topLevel, siteHost: site, allowedPath: path })

test("a tab or popup may open only the account page, the allowed path page and about:blank", () => {
  assert.equal(refused(`https://${site}/users/edit`, true), false)
  assert.equal(refused(`https://${site}/paths/111`, true), false)
  assert.equal(refused("about:blank", true), false)
  for (const url of [`https://${site}/paths/222`, `https://${site}/lessons/1`, `https://${site}/course_sessions/5/video`, `https://${site}/`, "https://other.example.test/paths/111", "data:text/html,x", "blob:https://skills.example.test/x", "javascript:alert(1)"]) {
    assert.equal(refused(url, true), true, url)
  }
})

test("a frame may load other hosts, but never another page of the site, so an embedded lesson is refused", () => {
  assert.equal(refused("https://widgets.example.test/embed", false), false)
  assert.equal(refused("about:blank", false), false)
  assert.equal(refused(`https://${site}/users/edit`, false), false)
  assert.equal(refused(`https://${site}/paths/111`, false), false)
  for (const url of [`https://${site}/lessons/3`, `https://${site}/paths/222`, `https://${site}/focuses/9`]) assert.equal(refused(url, false), true, url)
})

test("before a path is allowed only the account page is; an address that cannot be read is refused", () => {
  assert.equal(refused(`https://${site}/paths/111`, true, ""), true)
  assert.equal(refused(`https://${site}/users/edit`, true, ""), false)
  assert.equal(refused("not an address", true), true)
  assert.equal(refused("", false), true)
})
