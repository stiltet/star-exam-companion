import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test, { type TestContext } from "node:test"
import { progressExams } from "../vendors/google/progress/progress-exams.ts"
import { insideCheckout } from "../vendors/google/progress/progress-settings.ts"
import { assertNoPrivateExamInExams, privateExamParts } from "./check-static-exams.ts"
import { checkedParts, indexParts, leakIn } from "./check-static-exams.ts"
import { migrateExams } from "../vendors/registry.ts"
import { examDir, listExams, loadExam, publicAchievements } from "./exam.ts"
import { moveExam, sourceRuleProblems } from "./exam-move.ts"
import { examFolders, physicalPath, privateExamsProblem } from "./exam-roots.ts"
import { allPrivateReadings } from "./private-reading.ts"
import { postScores } from "./scores-route.ts"
import { testRoot } from "./test-exam.ts"
import { writeFileSet } from "./exam-v2.ts"
import { plainFiles } from "./plain-exam-fixture.ts"

// Two made-up exams: a public one in <repo>/exams/ and a private one in <store>/exams/, each in a scratch folder. The store is
// outside the repo, as it must be. The environment is put back when the test ends.
function world(t: TestContext, options: { store?: string } = {}) {
  const scratch = mkdtempSync(path.join(tmpdir(), "exam-private-"))
  const repo = path.join(scratch, "repo")
  const store = options.store ?? path.join(scratch, "store")
  const saved = { dir: process.env.QUIZ_PRIVATE_DIR, demo: process.env.NEXT_PUBLIC_DEMO_ROOT }
  process.env.QUIZ_PRIVATE_DIR = store
  delete process.env.NEXT_PUBLIC_DEMO_ROOT
  t.after(() => {
    if (saved.dir === undefined) delete process.env.QUIZ_PRIVATE_DIR
    else process.env.QUIZ_PRIVATE_DIR = saved.dir
    if (saved.demo === undefined) delete process.env.NEXT_PUBLIC_DEMO_ROOT
    else process.env.NEXT_PUBLIC_DEMO_ROOT = saved.demo
    rmSync(scratch, { recursive: true, force: true })
  })
  const put = (where: "public" | "private", id: string, subject: string, edit: (files: ReturnType<typeof plainFiles>) => void = () => {}): string => {
    const files = plainFiles(id, subject)
    files["exam.json"] = { ...(files["exam.json"] as object), visibility: where }
    edit(files)
    const dir = path.join(where === "public" ? path.join(repo, "exams") : path.join(store, "exams"), id)
    writeFileSet(files, dir)
    return dir
  }
  mkdirSync(repo, { recursive: true })
  return { scratch, repo, store, put }
}

test("both roots are listed, each exam says where it is, and a private exam loads like a public one", (t) => {
  const { repo, store, put } = world(t)
  put("public", "open-maths", "Maths")
  const privateDir = put("private", "own-history", "History")
  assert.deepEqual(listExams(repo).map((exam) => [exam.id, exam.visibility]), [["own-history", "private"], ["open-maths", "public"]])
  assert.deepEqual(listExams(repo, { publicOnly: true }).map((exam) => exam.id), ["open-maths"])
  const exam = loadExam(repo, "own-history")
  assert.equal(exam.meta.visibility, "private")
  assert.equal(exam.dir, privateDir)
  assert.ok(exam.dir.startsWith(store), "the private exam is read from the store")
  // Everything a study mode needs is read from the folder: the terms, the sections and the study topics, with no network.
  assert.ok(exam.glossary.ok && exam.glossary.glossary.terms.length > 0)
  assert.equal(exam.sections.length, 2)
  assert.equal(loadExam(repo, "open-maths").meta.visibility, "public")
})

test("a private exam is absent from git's file list of the repo, from the static listing and from the progress listing's public side", (t) => {
  const { repo, put } = world(t)
  put("public", "open-maths", "Maths")
  put("private", "own-history", "History")
  const git = (...args: string[]) => spawnSync("git", args, { cwd: repo, encoding: "utf8" })
  assert.equal(git("init", "--quiet").status, 0)
  assert.equal(git("add", "-A").status, 0)
  const tracked = git("ls-files").stdout.split("\n")
  assert.ok(tracked.some((file) => file.startsWith("exams/open-maths/")))
  assert.equal(tracked.some((file) => file.includes("own-history")), false)
  assert.equal(existsSync(path.join(repo, "exams", "own-history")), false)
  // The static build reads the public exams alone.
  assert.deepEqual(listExams(repo, { publicOnly: true }).map((exam) => exam.id), ["open-maths"])
  // The progress command looks at both, and names an exam that has no learning path.
  assert.deepEqual(progressExams(repo, "skills.example.test").skipped, ["open-maths", "own-history"])
})

test("an exam whose visibility disagrees with its folder is refused, both ways", (t) => {
  const { repo, put } = world(t)
  put("public", "wrongly-private", "Maths", (files) => { files["exam.json"] = { ...(files["exam.json"] as object), visibility: "private" } })
  put("private", "wrongly-public", "History", (files) => { files["exam.json"] = { ...(files["exam.json"] as object), visibility: "public" } })
  assert.deepEqual(listExams(repo), [])
  assert.throws(() => loadExam(repo, "wrongly-private"), /says visibility "private" but is in the public exams folder.*exam:move wrongly-private --private/)
  assert.throws(() => loadExam(repo, "wrongly-public"), /says visibility "public" but is in the private exams folder/)
  assert.throws(() => assertNoPrivateExamInExams(repo), /exam wrongly-private, which is not public/)
})

test("an id held by both roots is refused, never chosen between", (t) => {
  const { repo, put } = world(t)
  put("public", "twin-exam", "Maths")
  put("private", "twin-exam", "Maths")
  assert.equal(examFolders(repo).length, 2)
  assert.deepEqual(listExams(repo), [])
  assert.throws(() => loadExam(repo, "twin-exam"), /in both exams\/ and the private store/)
})

test("a private store inside the repository, a relative one, and the static demo give no private exams", (t) => {
  const { scratch, repo, put } = world(t)
  put("private", "own-history", "History")
  assert.equal(privateExamsProblem(repo), null)
  assert.deepEqual(listExams(repo).map((exam) => exam.id), ["own-history"])

  process.env.QUIZ_PRIVATE_DIR = path.join(repo, "store")
  assert.match(privateExamsProblem(repo) ?? "", /outside the repository/)
  assert.deepEqual(listExams(repo), [])

  // A store in a folder that has a .git, even outside the repo's own folder, is refused as well.
  const other = path.join(scratch, "elsewhere")
  mkdirSync(path.join(other, ".git"), { recursive: true })
  process.env.QUIZ_PRIVATE_DIR = path.join(other, "store")
  assert.match(privateExamsProblem(repo) ?? "", /outside the repository/)

  process.env.QUIZ_PRIVATE_DIR = "relative/store"
  assert.match(privateExamsProblem(repo) ?? "", /absolute path/)
  assert.deepEqual(listExams(repo), [])

  process.env.QUIZ_PRIVATE_DIR = path.join(scratch, "store")
  process.env.NEXT_PUBLIC_DEMO_ROOT = "/demo"
  assert.match(privateExamsProblem(repo) ?? "", /static demo/)
  assert.deepEqual(listExams(repo), [])
})

test("a relative link that points nowhere is read from where its folder really is, so a store behind it is found inside the repository", (t) => {
  const { scratch, repo } = world(t)
  // <scratch>/data/link is a link to the real folder <repo>/inner, and <repo>/inner/dangling points at ../gitdir, which is <repo>/gitdir.
  // Read from the name it was reached by, the link would lead to <scratch>/data/gitdir, outside the repository.
  mkdirSync(path.join(repo, "inner"), { recursive: true })
  mkdirSync(path.join(scratch, "data"), { recursive: true })
  symlinkSync(path.join(repo, "inner"), path.join(scratch, "data", "link"))
  symlinkSync("../gitdir", path.join(repo, "inner", "dangling"))
  const store = path.join(scratch, "data", "link", "dangling", "store")
  assert.equal(physicalPath(store), path.join(realpathSync(repo), "gitdir", "store"))
  process.env.QUIZ_PRIVATE_DIR = store
  assert.match(privateExamsProblem(repo) ?? "", /outside the repository/)
  assert.equal(insideCheckout(store), false, "the repository here has no .git, so only the store check above applies")
  mkdirSync(path.join(repo, ".git"))
  assert.equal(insideCheckout(store), true)
})

test("links add up across a whole path: one chain whose target runs through another is refused when together they pass twenty", (t) => {
  const { scratch } = world(t)
  const chain = (prefix: string, count: number, end: string) => {
    for (let index = 0; index < count; index += 1) symlinkSync(index === count - 1 ? end : path.join(scratch, `${prefix}${index + 1}`), path.join(scratch, `${prefix}${index}`))
    return path.join(scratch, `${prefix}0`)
  }
  // b0 .. b11 lead to a folder that does not exist; a0 .. a11 lead into b0. Each chain alone is twelve links, together twenty-four.
  const second = chain("b", 12, path.join(scratch, "nowhere"))
  const first = chain("a", 12, path.join(second, "inside"))
  assert.throws(() => physicalPath(path.join(first, "deeper")), /more than 20 links/)
  assert.doesNotThrow(() => physicalPath(second), "twelve links on their own are resolved")
})

test("a path through more than twenty links is refused, never treated as being where its last name says", (t) => {
  const { scratch, repo } = world(t)
  mkdirSync(path.join(repo, ".git"), { recursive: true })
  // l0 -> l1 -> ... -> l21 -> <repo>/inside, where l21 points at a folder that does not exist yet.
  const links = Array.from({ length: 22 }, (_, index) => path.join(scratch, `l${index}`))
  links.forEach((link, index) => symlinkSync(index === links.length - 1 ? path.join(repo, "inside") : links[index + 1] as string, link))
  assert.throws(() => physicalPath(links[0] as string), /more than 20 links/)
  process.env.QUIZ_PRIVATE_DIR = links[0] as string
  assert.match(privateExamsProblem(repo) ?? "", /more than 20 links/)
  assert.deepEqual(listExams(repo), [])
  assert.equal(insideCheckout(links[0] as string), true, "a folder whose place cannot be told is refused")
})

test("the static build's check refuses a private exam in exams/ and finds private exam text in a source file", (t) => {
  const { scratch, repo, put } = world(t)
  const long = "A private definition long enough to be compared against the static build's source files."
  put("private", "own-history", "History", (files) => { files["glossary.yaml"] = `entries:\n  - term: Alpha\n    meaning: ${long}\n    source: N\n` })
  put("public", "open-maths", "Maths")
  assert.doesNotThrow(() => assertNoPrivateExamInExams(repo))
  const parts = privateExamParts(repo)
  assert.ok(parts.some((part) => part.includes(long)))
  const leaking = path.join(scratch, "leak.txt")
  writeFileSync(leaking, `copied: ${long}`)
  assert.equal(leakIn(leaking, "/nowhere", indexParts(parts)), "text")
  const clean = path.join(scratch, "clean.txt")
  writeFileSync(clean, "nothing of the private exam is here")
  assert.equal(leakIn(clean, "/nowhere", indexParts(parts)), null)
  assert.ok(checkedParts(long).length > 0)
})

test("exam:move refuses an exam folder that holds a link, in either direction, and leaves the exam where it was", async (t) => {
  const { scratch, repo, store, put } = world(t)
  put("public", "open-maths", "Maths")
  const outside = path.join(scratch, "outside.txt")
  writeFileSync(outside, "text outside the exam folder")
  symlinkSync(outside, path.join(repo, "exams", "open-maths", "linked.txt"))
  await assert.rejects(() => moveExam(repo, "open-maths", "private"), /must not contain linked files|holds a link[\s\S]*never links/)
  assert.equal(existsSync(path.join(repo, "exams", "open-maths", "exam.json")), true, "still in exams/")
  assert.equal(existsSync(path.join(store, "exams", "open-maths")), false, "nothing was left in the store")
  put("private", "own-history", "History")
  symlinkSync(outside, path.join(store, "exams", "own-history", "linked.txt"))
  await assert.rejects(() => moveExam(repo, "own-history", "public"), /must not contain linked files|holds a link/)
  assert.equal(existsSync(path.join(store, "exams", "own-history", "exam.json")), true, "still private")
  assert.equal(existsSync(path.join(repo, "exams", "own-history")), false, "nothing was left in exams/")
})

test("exam:move makes an exam private and back, rewriting its visibility, and the public move runs the source rule first", async (t) => {
  const { repo, store, put } = world(t)
  put("public", "open-maths", "Maths")

  const toPrivate = await moveExam(repo, "open-maths", "private")
  assert.equal(toPrivate.to, "private")
  assert.equal(existsSync(path.join(repo, "exams", "open-maths")), false)
  assert.equal(toPrivate.dir, path.join(store, "exams", "open-maths"))
  assert.equal((JSON.parse(readFileSync(path.join(toPrivate.dir, "exam.json"), "utf8")) as { visibility: string }).visibility, "private")
  assert.equal(loadExam(repo, "open-maths").meta.visibility, "private")
  await assert.rejects(() => moveExam(repo, "open-maths", "private"), /already private/)
  await assert.rejects(() => moveExam(repo, "no-such-exam", "public"), /no exam "no-such-exam"/)

  // No licence on the source: the move to public is refused, and the exam stays private.
  await assert.rejects(() => moveExam(repo, "open-maths", "public"), /cannot be made public[\s\S]*source N has no licence/)
  assert.equal(loadExam(repo, "open-maths").meta.visibility, "private")

  writeFileSync(path.join(toPrivate.dir, "sources.json"), JSON.stringify([{ id: "N", title: "Notes", url: "https://example.com/notes", licence: "own words" }]))
  const toPublic = await moveExam(repo, "open-maths", "public")
  assert.equal(toPublic.dir, path.join(repo, "exams", "open-maths"))
  assert.equal(existsSync(path.join(store, "exams", "open-maths")), false)
  assert.equal(loadExam(repo, "open-maths").meta.visibility, "public")
  assert.match(toPublic.notes.join(" "), /not yet committed/)
})

test("exam:move to public refuses an exam that holds text from a private reading or the store's path", async (t) => {
  const { store, repo, put } = world(t)
  const text = "Synthetic guarded private sentence for the move-to-public leak check."
  const course = path.join(store, "some-exam", "1")
  mkdirSync(course, { recursive: true })
  writeFileSync(path.join(course, `${createHash("sha256").update("1").digest("hex")}.json`), JSON.stringify({ pageId: "1", title: "T", text, savedAt: "2026-01-01T00:00:00.000Z" }))
  put("private", "own-history", "History", (files) => {
    files["sources.json"] = [{ id: "N", title: "Notes", url: "https://example.com/notes", licence: "own words" }]
    files["glossary.yaml"] = `entries:\n  - term: Alpha\n    meaning: ${text}\n    source: N\n`
  })
  await assert.rejects(() => moveExam(repo, "own-history", "public"), /glossary\.yaml holds text from a private reading/)
  assert.equal(existsSync(path.join(repo, "exams", "own-history")), false)
  assert.equal(loadExam(repo, "own-history").meta.visibility, "private")
})

test("the source rule wants every source to say what lets it be published", () => {
  assert.deepEqual(sourceRuleProblems([{ id: "A", title: "a", url: "https://example.com/a", licence: "CC BY 4.0" }]), [])
  assert.match(sourceRuleProblems([])[0], /no source/)
  assert.match(sourceRuleProblems([{ id: "B", title: "b", url: "https://example.com/b" }])[0], /source B has no licence/)
  assert.match(sourceRuleProblems([{ id: "C", title: "c", url: "https://example.com/c", licence: "  " }])[0], /sources\.json 0\.licence/)
  assert.match(sourceRuleProblems("not a list")[0], /sources\.json \(whole file\)/)
})

test("a second made-up exam in the other root is moved independently of the first", async (t) => {
  const { repo, put } = world(t)
  put("public", "open-maths", "Maths")
  put("public", "open-history", "History")
  await moveExam(repo, "open-history", "private")
  assert.deepEqual(listExams(repo).map((exam) => [exam.id, exam.visibility]), [["open-history", "private"], ["open-maths", "public"]])
})

test("the private exams folder is never read as an exam's readings, and no exam is called exams", async (t) => {
  const { repo, store, put } = world(t)
  put("private", "own-history", "History")
  // An exam folder whose name is all digits would look like a course of an exam called "exams" to the readings walk.
  put("private", "2024", "Digits")
  const course = path.join(store, "some-exam", "1")
  mkdirSync(course, { recursive: true })
  writeFileSync(path.join(course, `${createHash("sha256").update("9").digest("hex")}.json`), JSON.stringify({ pageId: "9", title: "T", text: "Synthetic reading text.", savedAt: "2026-01-01T00:00:00.000Z" }))
  const readings = await allPrivateReadings()
  assert.deepEqual(readings.map((record) => record.pageId), ["9"])
  put("public", "exams", "Reserved")
  assert.equal(listExams(repo).some((exam) => exam.id === "exams"), false)
  await assert.rejects(() => moveExam(repo, "exams", "private"), /no exam "exams"/)
})

test("the About page publishes only public exams' achievements", (t) => {
  const { repo, put } = world(t)
  const award = { issuer: "The board", result: "Passed June 2026" }
  put("public", "open-maths", "Maths", (files) => { files["exam.json"] = { ...(files["exam.json"] as object), visibility: "public", achievement: award } })
  put("private", "own-history", "History", (files) => { files["exam.json"] = { ...(files["exam.json"] as object), visibility: "private", achievement: award } })
  assert.deepEqual(publicAchievements(repo), [{ id: "open-maths", title: "Maths basics", achievement: award }])
  assert.equal(listExams(repo).filter((exam) => exam.achievement).length, 2, "the app itself still lists both")
  assert.match(readFileSync(path.join(testRoot, "quiz/app/about/page.tsx"), "utf8"), /publicAchievements\(\)/)
})

test("the exams the repo ships are all public, and an empty demo base path still counts as the demo", (t) => {
  assert.doesNotThrow(() => assertNoPrivateExamInExams(testRoot))
  const { repo, put } = world(t)
  put("private", "own-history", "History")
  assert.equal(listExams(repo).length, 1)
  process.env.NEXT_PUBLIC_DEMO_ROOT = ""
  assert.match(privateExamsProblem(repo) ?? "", /static demo/)
  assert.deepEqual(listExams(repo), [])
})

test("an answer to a private exam is saved as ids and a mode alone, with none of the exam's text", async (t) => {
  const { scratch, repo, put } = world(t)
  put("private", "own-history", "History")
  const saved = { root: process.env.QUIZ_ROOT, exam: process.env.QUIZ_EXAM, setting: process.env.QUIZ_EXAM_SETTING_FILE, scores: process.env.QUIZ_SCORES_FILE, cwd: process.cwd() }
  const scores = path.join(scratch, "scores.jsonl")
  process.env.QUIZ_ROOT = repo
  process.env.QUIZ_EXAM = "own-history"
  process.env.QUIZ_EXAM_SETTING_FILE = path.join(scratch, "none.json")
  process.env.QUIZ_SCORES_FILE = scores
  t.after(() => {
    for (const [key, value] of [["QUIZ_ROOT", saved.root], ["QUIZ_EXAM", saved.exam], ["QUIZ_EXAM_SETTING_FILE", saved.setting], ["QUIZ_SCORES_FILE", saved.scores]] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  const line = { id: "00000000-0000-4000-8000-000000000042", at: new Date().toISOString(), mode: "flashcard", asked: ["Alpha"], missed: ["Alpha"] }
  const response = await postScores(new Request("http://localhost/api/scores", {
    method: "POST",
    headers: { host: "localhost", origin: "http://localhost", "content-type": "application/json", "x-quiz-exam": "own-history" },
    body: JSON.stringify({ answers: [line] }),
  }))
  assert.equal(response.status, 200)
  const text = readFileSync(scores, "utf8")
  assert.deepEqual(Object.keys(JSON.parse(text.trim()) as object).sort(), ["asked", "at", "date", "id", "missed", "mode", "session"])
  for (const content of ["History basics", "A made-up History exam", "The teacher's own notes"]) assert.equal(text.includes(content), false, content)
})

// Review round on the move, the store and the listings. Each test names the claim it settles.

// Runs the body with a path made unwritable, and puts its mode back before the test's own clean-up deletes the scratch folder.
async function whileLocked(target: string, mode: number, body: () => Promise<void>): Promise<void> {
  chmodSync(target, mode)
  try {
    await body()
  } finally {
    chmodSync(target, 0o755)
  }
}

test("a move that fails part way leaves the exam where it was, with no staged copy and no half-made one", async (t) => {
  const { repo, store, put } = world(t)
  const dir = put("public", "open-maths", "Maths")
  // The copy goes wrong after it was made (a file too many in it): the staged copy goes, and the exam stays where it was.
  await assert.rejects(() => moveExam(repo, "open-maths", "private", { afterCopy: (staged) => writeFileSync(path.join(staged, "stray.txt"), "x") }), /different number of files/)
  assert.deepEqual(existsSync(path.join(store, "exams")) ? readdirSync(path.join(store, "exams")) : [], [])
  assert.equal(existsSync(path.join(dir, "exam.json")), true)
})

test("a move whose old folder cannot be removed puts the exam back as one copy where it was", async (t) => {
  const { repo, store, put } = world(t)
  const dir = put("public", "open-maths", "Maths")
  await whileLocked(dir, 0o500, async () => {
    await assert.rejects(() => moveExam(repo, "open-maths", "private"), /nothing was moved/)
    assert.deepEqual(existsSync(path.join(store, "exams")) ? readdirSync(path.join(store, "exams")) : [], [])
    assert.equal(existsSync(path.join(dir, "exam.json")), true)
    assert.deepEqual(listExams(repo).map((exam) => [exam.id, exam.visibility]), [["open-maths", "public"]])
  })
})

test("the checks of a move to public run on the copy that is published, not on the folder it was made from", async (t) => {
  const { repo, put } = world(t)
  put("private", "own-history", "History", (files) => { files["sources.json"] = [{ id: "N", title: "Notes", url: "https://example.com/notes", licence: "own words" }] })
  const text = "Synthetic late sentence that appears in the copy after the first look at the folder."
  const course = path.join(process.env.QUIZ_PRIVATE_DIR!, "some-exam", "1")
  mkdirSync(course, { recursive: true })
  writeFileSync(path.join(course, `${createHash("sha256").update("2").digest("hex")}.json`), JSON.stringify({ pageId: "2", title: "T", text, savedAt: "2026-01-01T00:00:00.000Z" }))
  await assert.rejects(
    () => moveExam(repo, "own-history", "public", { afterCopy: (staged) => writeFileSync(path.join(staged, "glossary.yaml"), `entries:\n  - term: Alpha\n    meaning: ${text}\n    source: N\n`) }),
    /glossary\.yaml holds text from a private reading/,
  )
  assert.equal(existsSync(path.join(repo, "exams", "own-history")), false)
  assert.deepEqual(readdirSync(path.join(repo, "exams")), [])
})

test("an exam still in format 1 is not moved, and nothing is left of the attempt", async (t) => {
  const { repo, store, put } = world(t)
  const dir = put("public", "old-maths", "Maths", (files) => { files["exam.json"] = { ...(files["exam.json"] as object), schemaVersion: undefined } })
  await assert.rejects(() => moveExam(repo, "old-maths", "private"))
  assert.equal(existsSync(path.join(dir, "exam.json")), true)
  assert.deepEqual(existsSync(path.join(store, "exams")) ? readdirSync(path.join(store, "exams")) : [], [])
})

test("an exam moved to the private store is readable by its owner alone", async (t) => {
  const { repo, store, put } = world(t)
  put("public", "open-maths", "Maths")
  const moved = await moveExam(repo, "open-maths", "private")
  for (const folder of [path.join(store, "exams"), moved.dir]) assert.equal(statSync(folder).mode & 0o077, 0, `${folder} is open to other accounts`)
  for (const name of readdirSync(moved.dir)) assert.equal(statSync(path.join(moved.dir, name)).mode & 0o077, 0, `${name} is open to other accounts`)
})

test("a private exams folder that is a link into the repository is refused, as the store itself would be", (t) => {
  const { scratch, repo, store } = world(t)
  const inside = path.join(repo, "inside")
  mkdirSync(inside, { recursive: true })
  mkdirSync(store, { recursive: true })
  symlinkSync(inside, path.join(store, "exams"))
  assert.match(privateExamsProblem(repo) ?? "", /outside the repository/)
  assert.deepEqual(listExams(repo), [])
  assert.equal(existsSync(path.join(scratch, "store", "exams")), true)
})

test("the reserved exams folder is not an exam name when an exam is named directly, migrated or read", (t) => {
  const { repo, put } = world(t)
  put("public", "exams", "Reserved")
  assert.throws(() => examDir(repo, "exams"), /not an exam name/)
  assert.throws(() => migrateExams(repo, ["exams"]), /not an exam name/)
})

test("the progress listing takes only the exams the loader would serve, and names every other folder as skipped", (t) => {
  const { repo, put } = world(t)
  const path5 = { certification: { name: "Cert", examPage: "https://example.com/e", examGuide: "https://example.com/g", learningPath: "https://skills.example.test/paths/5" } }
  const withPath = (visibility: string) => (files: ReturnType<typeof plainFiles>) => { files["exam.json"] = { ...(files["exam.json"] as object), ...path5, visibility } }
  put("public", "open-maths", "Maths", withPath("public"))
  put("public", "twin-exam", "Maths", withPath("public"))
  put("private", "twin-exam", "Maths", withPath("private"))
  put("public", "wrongly-private", "Maths", withPath("private"))
  const badName = path.join(repo, "exams", "Bad_Name")
  writeFileSet(plainFiles("open-maths", "Maths"), badName)
  const listed = progressExams(repo, "skills.example.test")
  assert.deepEqual(listed.exams.map((exam) => exam.id), ["open-maths"])
  assert.deepEqual(listed.skipped, ["Bad_Name", "twin-exam", "wrongly-private"])
})

test("the static build's check compares private exams even when the demo variable is set in its environment", (t) => {
  const { scratch, repo, put } = world(t)
  const long = "A private definition long enough to be compared against the static build's source files."
  put("public", "open-maths", "Maths")
  put("private", "own-history", "History", (files) => { files["glossary.yaml"] = `entries:\n  - term: Alpha\n    meaning: ${long}\n    source: N\n` })
  for (const folder of ["quiz", "pages-static"]) mkdirSync(path.join(repo, folder), { recursive: true })
  writeFileSync(path.join(repo, "quiz", "copy.txt"), `copied: ${long}`)
  const run = spawnSync(process.execPath, [path.join(testRoot, "quiz/lib/check-static-exams.ts"), repo], { encoding: "utf8", env: { ...process.env, QUIZ_PRIVATE_DIR: process.env.QUIZ_PRIVATE_DIR, NEXT_PUBLIC_DEMO_ROOT: "/demo" } })
  assert.equal(run.status, 1, run.stderr)
  assert.match(run.stderr, /text from a private exam/)
  assert.ok(scratch.length > 0)
})

test("the About page reads its achievements from the public listing alone", () => {
  const source = readFileSync(path.join(testRoot, "quiz/app/about/page.tsx"), "utf8")
  assert.match(source, /const achievements = publicAchievements\(\)/)
  assert.doesNotMatch(source, /listExams|loadExam|activePack/)
  assert.deepEqual([...source.matchAll(/\.achievement\b/g)].length > 0, true)
})

// Second outside review of the move, the migration and the store.

test("a move to private stages its copy in a folder only its owner can open, in a private exams folder made owner-only first, and never deletes another folder", async (t) => {
  const { repo, store, put } = world(t)
  put("public", "open-maths", "Maths")
  // An exams folder that already exists and is open to other accounts, and a folder that happens to carry the staging name.
  mkdirSync(path.join(store, "exams", ".moving-open-maths"), { recursive: true })
  chmodSync(path.join(store, "exams"), 0o755)
  writeFileSync(path.join(store, "exams", ".moving-open-maths", "keep.txt"), "someone else's data")
  const seen: number[] = []
  // The copy sits in a holder folder of its own inside the exams folder: neither is open to other accounts while the copy exists.
  await moveExam(repo, "open-maths", "private", { afterCopy: (staged) => { seen.push(statSync(path.dirname(staged)).mode & 0o077, statSync(path.dirname(path.dirname(staged))).mode & 0o077) } })
  assert.deepEqual(seen, [0, 0], "while the copy exists, neither its holder nor the folder around it is open to other accounts")
  assert.equal(readFileSync(path.join(store, "exams", ".moving-open-maths", "keep.txt"), "utf8"), "someone else's data")
  assert.deepEqual(readdirSync(path.join(store, "exams")).sort(), [".moving-open-maths", "open-maths"])
})

test("a move to private refuses a copy that holds linked files or private reading files, as the loader would, and leaves the exam where it was", async (t) => {
  const { repo, store, scratch, put } = world(t)
  const outside = path.join(scratch, "outside.txt")
  writeFileSync(outside, "not the exam's")
  for (const [name, plant] of [
    ["linked", (dir: string) => symlinkSync(outside, path.join(dir, "notes.txt"))],
    ["private reading", (dir: string) => { mkdirSync(path.join(dir, "private-readings")); writeFileSync(path.join(dir, "private-readings", "x.json"), "{}") }],
  ] as const) {
    const id = name === "linked" ? "linked-history" : "reading-history"
    const dir = put("public", id, "History")
    plant(dir)
    await assert.rejects(() => moveExam(repo, id, "private"), /must not contain (linked files|private reading files)/, name)
    assert.equal(existsSync(path.join(store, "exams", id)), false, name)
    assert.equal(existsSync(path.join(dir, "exam.json")), true, name)
  }
  assert.deepEqual(readdirSync(path.join(store, "exams")), [])
})

test("a private exams path that is not a readable folder is reported, never read as no exams", (t) => {
  const { repo, store, put } = world(t)
  put("public", "open-maths", "Maths")
  mkdirSync(store, { recursive: true })
  writeFileSync(path.join(store, "exams"), "a file where the folder should be")
  assert.throws(() => listExams(repo), /exams.*cannot be read as a folder of exams/)
})
