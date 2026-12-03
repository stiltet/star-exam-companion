import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { CardsProblem, accountRefusal, buildProgressFile, cardsFromHtml, courseIds, quizTargets, scoreFromText, toActivities, toUnits, viewsDisagree, type RawCard } from "./progress-cards.ts"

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
    { name: "Example Lab One", kind: "lab", percent: 100, done: true, units: [] },
    { name: "Example Course & Basics", kind: "course", percent: 100, done: true, units: [] },
    { name: "Example Course Two", kind: "course", percent: 50, done: false, units: [] },
    { name: "Example Course Three", kind: "course", percent: 0, done: false, units: [] },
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
  assert.deepEqual(toActivities([{ ...base, completed: true, progress: "1" }]).activities[0], { name: "A", kind: "course", percent: 100, done: true, units: [] })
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

test("the sign-in refusal: an unconfirmed account stops, any signed-in account passes, and no reason holds an address", () => {
  assert.match(accountRefusal(null) ?? "", /Could not confirm/)
  assert.equal(accountRefusal("me@example.test"), null)
  assert.ok(!(accountRefusal(null) ?? "").includes("@"), "a reason never holds an address")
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

test("a course page's cards become its units, quiz included, in the page's order; an empty or nameless page is a problem", () => {
  const units = toUnits([
    { name: "Intro", type: "html_bundle", completed: true, progress: null },
    { name: "Quiz", type: "quiz", completed: false, progress: null },
  ])
  assert.deepEqual(units, [
    { name: "Intro", kind: "html_bundle", done: true },
    { name: "Quiz", kind: "quiz", done: false },
  ])
  assert.throws(() => toUnits([]), CardsProblem)
  assert.throws(() => toUnits([{ name: " ", type: "quiz", completed: true, progress: null }]), CardsProblem)
})

test("course addresses are read from the structured data, on the site itself only, and a name with two addresses is a problem", () => {
  const block = { hasPart: [{ name: "One", url: "https://skills.example.test/course_templates/11" }, { name: "Two", url: "https://skills.example.test/course_templates/22/" }] }
  const ids = courseIds([block, { name: "Elsewhere", url: "https://other.example.test/course_templates/33" }, { name: "Not a course", url: "https://skills.example.test/lessons/4" }, { name: "Bad", url: "not an address" }], "skills.example.test")
  assert.deepEqual([...ids], [["One", 11], ["Two", 22]])
  assert.throws(() => courseIds([{ name: "One", url: "https://skills.example.test/course_templates/11" }, { name: "One", url: "https://skills.example.test/course_templates/12" }], "skills.example.test"), CardsProblem)
  assert.equal(courseIds([], "skills.example.test").size, 0)
})

test("only completed quizzes are targeted, from their card's address; a completed quiz with no readable address is a problem", () => {
  const quiz = (completed: boolean, path?: string): RawCard => ({ name: "Quiz", type: "quiz", completed, progress: null, ...(path === undefined ? {} : { path }) })
  const cards: RawCard[] = [{ name: "Intro", type: "html_bundle", completed: true, progress: null, path: "/paths/5/course_sessions/9/video/1" }, quiz(true, "/paths/5/course_sessions/9/quizzes/77"), quiz(false, "/paths/5/course_sessions/9/quizzes/78")]
  assert.deepEqual(quizTargets(cards, 5, 31), [{ unit: 1, open: "/paths/5/course_sessions/9/quizzes/77", landing: "/paths/5/course_templates/31/quizzes/77" }])
  assert.throws(() => quizTargets([quiz(true)], 5, 31), CardsProblem)
  assert.throws(() => quizTargets([quiz(true, "/paths/6/course_sessions/9/quizzes/77")], 5, 31), CardsProblem)
  assert.throws(() => quizTargets([quiz(true, "/lessons/4")], 5, 31), CardsProblem)
})

test("a score is a whole percent from 0 to 100 read from the quiz page's text", () => {
  assert.equal(scoreFromText(" Your score : 100 %"), 100)
  assert.equal(scoreFromText("Your score: 66%"), 66)
  assert.equal(scoreFromText("0%"), 0)
  for (const text of ["", "Your score", "Your score : 101 %", "1000%"]) assert.throws(() => scoreFromText(text), CardsProblem, text)
})
