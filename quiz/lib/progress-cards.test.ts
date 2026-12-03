import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { CardsProblem, accountRefusal, buildProgressFile, cardsFromHtml, toActivities, viewsDisagree, type RawCard } from "./progress-cards.ts"

// The fixture is hand-written with invented names: no real account, course or progress data.
const fixture = readFileSync(new URL("./fixtures/progress-path.html", import.meta.url), "utf8")

test("the fixture's cards are read from their attributes, entities decoded", () => {
  const cards = cardsFromHtml(fixture)
  assert.equal(cards.length, 5)
  assert.deepEqual(cards[1], { name: "Example Course & Basics", type: "course", completed: true, progress: null })
  assert.deepEqual(cards[2], { name: "Example Course Two", type: "course", completed: false, progress: "0.5" })
})

test("activities carry name, kind, percent and done; other card kinds are left out and counted", () => {
  const { activities, skipped } = toActivities(cardsFromHtml(fixture))
  assert.equal(skipped, 1)
  assert.deepEqual(activities, [
    { name: "Example Lab One", kind: "lab", percent: 100, done: true },
    { name: "Example Course & Basics", kind: "course", percent: 100, done: true },
    { name: "Example Course Two", kind: "course", percent: 50, done: false },
    { name: "Example Course Three", kind: "course", percent: 0, done: false },
  ])
})

test("a bar of exactly 1 is done at 100 as the plan says; a bar that only rounds to 100 is 99 and not done", () => {
  const base: RawCard = { name: "A", type: "course", completed: false, progress: null }
  const full = toActivities([{ ...base, progress: "1" }]).activities[0]
  assert.deepEqual([full?.percent, full?.done], [100, true])
  for (const progress of ["0.996", "0.995", "0.999999"]) {
    const activity = toActivities([{ ...base, progress }]).activities[0]
    assert.deepEqual([activity?.percent, activity?.done], [99, false], progress)
  }
  assert.deepEqual(toActivities([{ ...base, completed: true, progress: "1" }]).activities[0], { name: "A", kind: "course", percent: 100, done: true })
})

test("a name listed twice is kept in order and returned as a duplicate, so the run can report it", () => {
  const card = (name: string): RawCard => ({ name, type: "course", completed: false, progress: null })
  const { activities, duplicates } = toActivities([card("A"), card("B"), card("A")])
  assert.deepEqual(activities.map((activity) => activity.name), ["A", "B", "A"])
  assert.deepEqual(duplicates, ["A"])
  assert.deepEqual(toActivities([card("A"), card("B")]).duplicates, [])
})

test("a progress fraction rounds to a whole percent", () => {
  const card: RawCard = { name: "A", type: "course", completed: false, progress: "0.0784313725490196" }
  assert.equal(toActivities([card]).activities[0]?.percent, 8)
})

test("a bad or contradictory card stops the run instead of guessing", () => {
  const base: RawCard = { name: "A", type: "course", completed: false, progress: null }
  assert.throws(() => toActivities([{ ...base, progress: "1.5" }]), CardsProblem)
  assert.throws(() => toActivities([{ ...base, progress: "" }]), CardsProblem)
  assert.throws(() => toActivities([{ ...base, progress: "abc" }]), CardsProblem)
  for (const odd of ["0x1", "1e0", " 0.5 ", "-0.1", ".5", "1.", "01"]) assert.throws(() => toActivities([{ ...base, progress: odd }]), CardsProblem, odd)
  assert.throws(() => toActivities([{ ...base, completed: true, progress: "0.4" }]), CardsProblem)
  assert.throws(() => toActivities([{ ...base, name: "  " }]), CardsProblem)
  assert.throws(() => toActivities([]), CardsProblem)
  assert.throws(() => toActivities([{ ...base, type: "assessment" }]), CardsProblem)
})

test("the grid and the list must agree", () => {
  const { activities } = toActivities(cardsFromHtml(fixture))
  assert.equal(viewsDisagree(activities, structuredClone(activities)), null)
  assert.match(viewsDisagree(activities, activities.slice(1)) ?? "", /grid shows 4/)
  const changed = structuredClone(activities)
  ;(changed[2] as { percent: number }).percent = 51
  assert.match(viewsDisagree(activities, changed) ?? "", /Activity 3 differs/)
})

test("the wrong-account refusal: unset, unconfirmed and different accounts stop; the same one, in any case, passes", () => {
  assert.match(accountRefusal(undefined, "me@example.test") ?? "", /not set/)
  assert.match(accountRefusal("  ", "me@example.test") ?? "", /not set/)
  assert.match(accountRefusal("me@example.test", null) ?? "", /Could not confirm/)
  assert.match(accountRefusal("me@example.test", "other@example.test") ?? "", /not PROGRESS_GOOGLE_ACCOUNT/)
  assert.equal(accountRefusal("Me@Example.test", " me@example.TEST "), null)
  for (const reason of [accountRefusal("me@example.test", "other@example.test"), accountRefusal(undefined, "x@example.test")]) {
    assert.ok(!(reason ?? "").includes("@"), "a reason never holds an address")
  }
})

test("the file holds the contract and no address", () => {
  const { activities } = toActivities(cardsFromHtml(fixture))
  const file = buildProgressFile("alpha-test", 111, activities, new Date("2026-12-02T15:00:00.000Z"))
  assert.deepEqual(Object.keys(file), ["fetchedAt", "exam", "path", "account", "activities"])
  assert.equal(file.fetchedAt, "2026-12-02T15:00:00.000Z")
  assert.equal(file.exam, "alpha-test")
  assert.equal(file.path, 111)
  assert.equal(file.account, "real")
  assert.ok(!JSON.stringify(file).includes("@"))
})
