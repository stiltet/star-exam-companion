import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import path from "node:path"
import test, { after } from "node:test"
import { BUILD_LOG, CLIPS_DIR, UNKNOWN_VOICE, VOICE_FILE, UNSTABLE_VOICE, voiceFingerprint, buildProblem, buildRecording, clipFile, pruneClips, createNightBuild, encodeNightAudio, nightAudioResponse, nightDir, nightDirFor, nightStatusResponse, scriptKey, writeJoinedWav } from "./night-build.ts"
import { joinWavs, nightParts, wavFromPcm, type NightBuildState, type NightPart } from "./night.ts"
import { renderSpeech } from "./say.ts"
import { savePrivateReading } from "./private-reading.ts"
import { LISTING_VERSION, manifestFile, textHash, writeManifest, type Manifest, type ManifestLesson } from "../vendors/google/reading/reading-crawl.ts"
import { crawlCompleteFor } from "../vendors/google/reading/reading-provider.ts"

// A test reads the default exam, whatever exam this machine has chosen on the Progress page.
process.env.QUIZ_EXAM_SETTING_FILE = "/nonexistent/active-exam.json"

const scratch = mkdtempSync(path.join(tmpdir(), "night-"))
after(() => {
  delete process.env.NIGHT_DIR
  rmSync(scratch, { recursive: true, force: true })
})

function tone(byte: number): Uint8Array {
  const pcm = new Uint8Array(4)
  pcm[0] = byte
  return wavFromPcm(pcm)
}

const parts: NightPart[] = [
  { courseId: "1", courseTitle: "Example", number: 1, title: "One", script: "One." },
  { courseId: "1", courseTitle: "Example", number: 2, title: "Two", script: "Two." },
]

async function settle(build: { begin: (retry: boolean) => NightBuildState }): Promise<NightBuildState> {
  let state = build.begin(false)
  for (let attempt = 0; attempt < 200 && (state.state === "building" || state.state === "checking"); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
    state = build.begin(false)
  }
  return state
}

test("a joined file matches the pure join, and a restart speaks only what is missing", async () => {
  const dir = path.join(scratch, "join")
  mkdirSync(dir)
  const first = path.join(dir, "a.wav")
  const second = path.join(dir, "b.wav")
  writeFileSync(first, tone(1))
  writeFileSync(second, tone(2))
  const dest = path.join(dir, "joined.wav")
  const durations = await writeJoinedWav([first, second], dest)
  const pure = joinWavs([tone(1), tone(2)])
  assert.deepEqual(durations, pure.durations)
  assert.deepEqual(readFileSync(dest), Buffer.from(pure.wav))

  const buildDir = path.join(scratch, "build")
  mkdirSync(path.join(buildDir, "b".repeat(64)), { recursive: true })
  const leftKey = scriptKey(parts)
  mkdirSync(path.join(buildDir, leftKey), { recursive: true })
  writeFileSync(path.join(buildDir, leftKey, "001.wav.123.partial"), "cut short")
  let calls = 0
  const failSecond = async (script: string, file: string) => {
    calls += 1
    if (script === "Two." && calls < 3) return false
    writeFileSync(file, tone(script === "One." ? 1 : 2))
    return true
  }
  const encode = async (_wav: string, m4a: string) => {
    writeFileSync(m4a, "audio")
  }
  await assert.rejects(() => buildRecording({ dir: buildDir, parts, render: failSecond, encode }), /could not speak reading 2 of course 1/)
  const ready = await buildRecording({ dir: buildDir, parts, render: failSecond, encode })
  assert.equal(calls, 3, "the finished reading is kept and only the failed one is spoken again")
  assert.equal(ready.chapters[1]?.title, "Two")
  assert.equal(statSync(buildDir).mode & 0o777, 0o700)
  assert.equal(exists(path.join(buildDir, "b".repeat(64))), false)
  assert.equal(exists(path.join(buildDir, leftKey, "001.wav.123.partial")), false, "a stopped say's leftover is cleared")
  const again = await buildRecording({ dir: buildDir, parts, render: failSecond, encode })
  assert.equal(calls, 3, "a finished recording is not spoken again")
  assert.equal(again.key, ready.key)

  const manifest = path.join(buildDir, ready.key, "manifest.json")
  assert.equal(JSON.parse(readFileSync(manifest, "utf8")).version, 1)
  writeFileSync(manifest, JSON.stringify({ hash: ready.key, duration: 1, chapters: [] }))
  await buildRecording({ dir: buildDir, parts, render: failSecond, encode })
  assert.equal(calls, 3, "a manifest from before versions is joined and encoded again from the kept clips, not spoken again")
  writeFileSync(manifest, "{\"version\":1,")
  await buildRecording({ dir: buildDir, parts, render: failSecond, encode })
  assert.equal(calls, 3, "a damaged manifest is joined and encoded again from the kept clips, not spoken again")
})

test("the recording lives in the user's caches folder, which a restart keeps", () => {
  const before = process.env.NIGHT_DIR
  delete process.env.NIGHT_DIR
  assert.equal(nightDir(), path.join(homedir(), "Library", "Caches", "star-exam-night"))
  process.env.NIGHT_DIR = "relative/path"
  assert.equal(nightDir(), path.join(homedir(), "Library", "Caches", "star-exam-night"))
  if (before === undefined) delete process.env.NIGHT_DIR
  else process.env.NIGHT_DIR = before
})

test("a joined file is refused when one reading is not a wav, and no read is left hanging", async () => {
  const dir = path.join(scratch, "bad-join")
  mkdirSync(dir)
  const good = path.join(dir, "a.wav")
  const bad = path.join(dir, "b.wav")
  writeFileSync(good, tone(1))
  writeFileSync(bad, "not a wav")
  await assert.rejects(() => writeJoinedWav([bad, good], path.join(dir, "joined.wav")), /not a wav/)
  await assert.rejects(() => writeJoinedWav([good, path.join(dir, "missing.wav"), good], path.join(dir, "joined.wav")), /ENOENT/)
})

test("a failed build can be tried again, and a stranger is refused before one starts", async () => {
  const dir = path.join(scratch, "retry")
  let fail = true
  const build = createNightBuild({
    dir,
    load: async () => {
      if (fail) throw new Error("Google answered 500 for contentObjects.json")
      return parts
    },
    render: async (_script, file) => {
      writeFileSync(file, tone(1))
      return true
    },
    encode: async (_wav, m4a) => {
      writeFileSync(m4a, "audio")
    },
  })
  const failed = await settle(build)
  assert.equal(failed.state, "failed")
  if (failed.state === "failed") assert.match(failed.error, /Google answered 500/)
  // The page sees "failed" first and the log line follows, so a loaded machine waits for it.
  const log = path.join(dir, BUILD_LOG)
  for (let attempt = 0; attempt < 200 && !(existsSync(log) && readFileSync(log, "utf8").endsWith("\n")); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.ok(existsSync(log), "the failure log line never appeared within 2 s")
  assert.match(readFileSync(log, "utf8"), /^\d{4}-\d{2}-\d{2}T[\d:.]+Z failed at 0 of 0: Google answered 500 for contentObjects\.json\n$/, "the Mac keeps a line for the failure")
  fail = false
  build.begin(true)
  let ready = build.begin(false)
  for (let attempt = 0; attempt < 200 && (ready.state === "building" || ready.state === "checking"); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
    ready = build.begin(false)
  }
  assert.equal(ready.state, "ready", JSON.stringify(ready))
  const refused = nightStatusResponse(new Request("http://evil.example/api/night", { headers: { host: "evil.example" } }))
  assert.equal(refused.status, 400)
})

test("a failed build can retry while its log is still being written", async () => {
  for (const preload of [false, true]) {
    const next = Promise.withResolvers<NightPart[]>()
    let loads = 0
    const build = createNightBuild({
      dir: path.join(scratch, `retry-during-log-${preload}`),
      load: () => {
        loads += 1
        return loads === 1 ? Promise.reject(new Error("offline")) : next.promise
      },
      render: async (_script, file) => {
        writeFileSync(file, tone(1))
        return true
      },
      encode: async (_wav, m4a) => {
        writeFileSync(m4a, "audio")
      },
    })
    build.begin(false, preload)
    const failedJob = build.idle()
    await Promise.resolve()
    if (!preload) assert.equal(build.begin(false).state, "failed")
    assert.equal(build.begin(!preload).state, "checking")
    const retryJob = build.idle()
    assert.equal(loads, 2)

    await failedJob
    assert.equal(build.begin(true).state, "checking")
    assert.equal(loads, 2, "the older log must not clear the new build")
    next.resolve(parts)
    await retryJob
    assert.equal(build.begin(false).state, "ready")
  }
})

test("the recording answers a byte range and refuses a range past the end", async () => {
  const dir = path.join(scratch, "audio")
  const key = "c".repeat(64)
  mkdirSync(path.join(dir, key), { recursive: true })
  writeFileSync(path.join(dir, key, "night.m4a"), "abcdefghijklmnopqrstuvwxyz")
  writeFileSync(path.join(dir, key, "manifest.json"), "{}")
  process.env.NIGHT_DIR = dir
  const partial = await nightAudioResponse(new Request(`http://localhost/api/night/audio/${key}`, { headers: { host: "localhost", range: "bytes=0-3" } }), Promise.resolve({ key }))
  assert.equal(partial.status, 206)
  assert.equal(partial.headers.get("content-range"), "bytes 0-3/26")
  assert.equal(await partial.text(), "abcd")
  const past = await nightAudioResponse(new Request(`http://localhost/api/night/audio/${key}`, { headers: { host: "localhost", range: "bytes=40-50" } }), Promise.resolve({ key }))
  assert.equal(past.status, 416)
  const missing = await nightAudioResponse(new Request("http://localhost/api/night/audio/nope", { headers: { host: "localhost" } }), Promise.resolve({ key: "../secret" }))
  assert.equal(missing.status, 404)
})

test("Night status and audio refuse a page belonging to another exam", async () => {
  const headers = { host: "localhost", "x-quiz-exam": "another-exam" }
  const status = nightStatusResponse(new Request("http://localhost/api/night", { headers }))
  const audio = await nightAudioResponse(new Request("http://localhost/api/night/audio/anything", { headers }), Promise.resolve({ key: "a".repeat(64) }))
  for (const response of [status, audio]) {
    assert.equal(response.status, 409)
    assert.equal(typeof (await response.json()).wrongExam, "string")
  }
})

test("a headerless older Night page cannot store another exam's recording under a legacy key", async () => {
  const before = { exam: process.env.QUIZ_EXAM, setting: process.env.QUIZ_EXAM_SETTING_FILE }
  process.env.QUIZ_EXAM = "agentic-architect"
  process.env.QUIZ_EXAM_SETTING_FILE = path.join(scratch, "no-exam-setting.json")
  try {
    const headers = { host: "localhost" }
    const status = nightStatusResponse(new Request("http://localhost/api/night", { headers }))
    const audio = await nightAudioResponse(new Request("http://localhost/api/night/audio/anything", { headers }), Promise.resolve({ key: "a".repeat(64) }))
    assert.equal(status.status, 409)
    assert.deepEqual(await status.json(), {
      ok: false,
      wrongExam: "agentic-architect",
      state: "failed",
      error: "The exam changed. Reload Night reading for the exam the Mac now serves.",
      done: 0,
      total: 0,
    })
    assert.equal(audio.status, 409)
    assert.deepEqual(await audio.json(), { ok: false, wrongExam: "agentic-architect" })
  } finally {
    if (before.exam === undefined) delete process.env.QUIZ_EXAM
    else process.env.QUIZ_EXAM = before.exam
    if (before.setting === undefined) delete process.env.QUIZ_EXAM_SETTING_FILE
    else process.env.QUIZ_EXAM_SETTING_FILE = before.setting
  }
})

test("a real recording's duration matches its chapter list", { timeout: 180_000, skip: process.platform !== "darwin" && "needs the Mac's say, afconvert and afinfo" }, async () => {
  const spoken = nightParts([
    { id: "1", title: "Example", readings: [{ number: 1, title: "One", paragraphs: [{ text: "Hello.", heading: false }] }, { number: 2, title: "Two", paragraphs: [{ text: "Good night.", heading: false }] }] },
  ])
  const ready = await buildRecording({
    dir: path.join(scratch, "real"),
    parts: spoken,
    render: (script, file) => renderSpeech(script, file, 60_000),
    encode: (wav, m4a) => encodeNightAudio(wav, m4a, 60_000),
  })
  assert.equal(ready.chapters[0]?.start, 0)
  assert.ok((ready.chapters[1]?.start ?? 0) > 0.5)
  const voice = await voiceFingerprint()
  assert.match(voice, /^[0-9a-f]{64}$/, "the real voice can be identified")
  assert.equal(await voiceFingerprint(), voice, "and gives the same fingerprint every time")
  const duration = await new Promise<number>((resolve, reject) => {
    execFile("afinfo", [path.join(scratch, "real", ready.key, "night.m4a")], { timeout: 30_000 }, (error, stdout) => {
      if (error) reject(error)
      const match = /estimated duration:\s+([\d.]+)/.exec(stdout)
      if (!match?.[1]) reject(new Error("afinfo gave no duration"))
      else resolve(Number(match[1]))
    })
  })
  assert.ok(Math.abs(duration - ready.duration) < 0.2, `encoded ${duration}s, chapters ${ready.duration}s`)
})

function exists(file: string): boolean {
  try {
    statSync(file)
    return true
  } catch {
    // The old hash directory is supposed to be gone.
    return false
  }
}

test("a recording already on the Mac is checked without being called a build", async () => {
  const dir = path.join(scratch, "checked")
  const deps = {
    dir,
    parts,
    render: async (_script: string, file: string) => {
      writeFileSync(file, tone(1))
      return true
    },
    encode: async (_wav: string, m4a: string) => {
      writeFileSync(m4a, "audio")
    },
  }
  const first: number[] = []
  await buildRecording({ ...deps, onProgress: (done) => first.push(done) })
  assert.equal(first[0], 0, "a real build says so before its first reading is spoken")
  const second: number[] = []
  await buildRecording({ ...deps, onProgress: (done) => second.push(done) })
  assert.deepEqual(second, [], "a recording that is already there is never reported as building")
  const build = createNightBuild({ dir, load: async () => parts, render: deps.render, encode: deps.encode })
  assert.deepEqual(build.begin(false), { state: "checking" })
  assert.equal((await settle(build)).state, "ready")
})

test("a system error reaches the page as a sentence without the Mac's paths", () => {
  const system = Object.assign(new Error("ENOENT: no such file or directory, open '/Users/someone/Library/Caches/star-exam-night/x'"), { code: "ENOENT" })
  assert.equal(buildProblem(system), "The Mac could not finish the recording. Try again.")
  assert.equal(buildProblem(new Error("The Mac could not encode the recording.")), "The Mac could not encode the recording.")
  assert.equal(buildProblem("odd"), "The Mac could not finish the recording. Try again.")
})

test("the phone fetches the recording past the browser's cache, since a rebuild keeps its address", () => {
  const source = readFileSync(new URL("../components/night-reader.tsx", import.meta.url), "utf8")
  assert.match(source, /fetch\(`\/api\/night\/audio\/\$\{ready\.key\}`, \{ cache: "no-store"/)
})

test("each exam keeps its night recording in its own folder, so one exam's build never clears another's", () => {
  const before = process.env.NIGHT_DIR
  delete process.env.NIGHT_DIR
  try {
    assert.equal(nightDirFor("generative-ai-leader"), nightDir(), "the default exam keeps the cache folder where its recording already is")
    assert.equal(nightDirFor("agentic-architect"), path.join(nightDir(), "agentic-architect"))
  } finally {
    if (before !== undefined) process.env.NIGHT_DIR = before
  }
})

test("a build in the default exam's folder clears its own old recordings and leaves another exam's folder alone", async () => {
  const before = process.env.NIGHT_DIR
  process.env.NIGHT_DIR = path.join(scratch, "per-exam")
  try {
    const mine = nightDirFor("generative-ai-leader")
    const theirs = nightDirFor("agentic-architect")
    assert.equal(path.dirname(theirs), mine, "the other exam's folder sits inside the default one, the case a prune could harm")
    const staleKey = "c".repeat(64)
    const theirKey = "d".repeat(64)
    mkdirSync(path.join(mine, staleKey), { recursive: true })
    writeFileSync(path.join(mine, staleKey, "night.m4a"), "old")
    mkdirSync(path.join(theirs, theirKey), { recursive: true })
    writeFileSync(path.join(theirs, theirKey, "night.m4a"), "theirs")
    writeFileSync(path.join(theirs, "partial.partial"), "theirs too")
    const encode = async (_wav: string, m4a: string) => {
      writeFileSync(m4a, "audio")
    }
    const render = async (script: string, file: string) => {
      writeFileSync(file, tone(script === "One." ? 1 : 2))
      return true
    }
    const ready = await buildRecording({ dir: mine, parts, render, encode })
    assert.equal(exists(path.join(mine, staleKey)), false, "this exam's old recording is cleared")
    assert.equal(exists(path.join(mine, ready.key, "night.m4a")), true, "and its new one is kept")
    assert.equal(readFileSync(path.join(theirs, theirKey, "night.m4a"), "utf8"), "theirs", "the other exam's recording is untouched")
    assert.equal(exists(path.join(theirs, "partial.partial")), true, "so is its unfinished work")
  } finally {
    if (before === undefined) delete process.env.NIGHT_DIR
    else process.env.NIGHT_DIR = before
  }
})

const speak = (spoken: string[]) => async (script: string, file: string) => {
  spoken.push(script)
  writeFileSync(file, tone(script.length))
  return true
}
const encodeStub = async (_wav: string, m4a: string) => {
  writeFileSync(m4a, "audio")
}
const second: NightPart[] = [parts[0] as NightPart, { ...(parts[1] as NightPart), script: "Two, changed." }]

test("the recording key and manifest keep their format, so the finished recording is served with no say and no encode", async () => {
  assert.equal(scriptKey(parts), "d9613c9fbcb5f8543b8df74c6396c10dec440097a4877797d4ebe008971295a5", "the key is a sha256 of the joined scripts, as it always was")
  const dir = path.join(scratch, "format")
  const spoken: string[] = []
  let encoded = 0
  const encode = async (wav: string, m4a: string) => {
    encoded += 1
    await encodeStub(wav, m4a)
  }
  const first = await buildRecording({ dir, parts, render: speak(spoken), encode })
  const manifest = readFileSync(path.join(dir, first.key, "manifest.json"), "utf8")
  assert.equal(JSON.parse(manifest).version, 1)
  assert.equal(first.key, scriptKey(parts))
  await buildRecording({ dir, parts, render: speak(spoken), encode })
  assert.deepEqual(spoken, ["One.", "Two."])
  assert.equal(encoded, 1)
})

test("a changed script speaks only the reading that changed, and the clips outlive the old recording folder", async () => {
  const dir = path.join(scratch, "clips")
  const spoken: string[] = []
  const first = await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub })
  assert.equal(exists(path.join(dir, CLIPS_DIR)), true)
  const seen: Array<[number, number]> = []
  const next = await buildRecording({ dir, parts: second, render: speak(spoken), encode: encodeStub, onProgress: (done, total) => seen.push([done, total]) })
  assert.deepEqual(spoken, ["One.", "Two.", "Two, changed."], "only the changed reading is spoken")
  assert.deepEqual(seen[0], [1, 2], "progress starts at the readings already spoken, not at 0")
  assert.equal(exists(path.join(dir, first.key)), false, "the old recording folder is removed")
  assert.equal(exists(clipFile(dir, "One.")), true, "the clips stay")
  assert.equal(exists(path.join(dir, next.key, "night.m4a")), true)
})

test("an old clip is deleted only after a finished build that is sure of its readings", async () => {
  const dir = path.join(scratch, "prune")
  const spoken: string[] = []
  await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub })
  const old = clipFile(dir, "Two.")
  await buildRecording({ dir, parts: second, render: speak(spoken), encode: encodeStub })
  assert.equal(exists(old), true, "no answer to canPrune deletes nothing")
  await buildRecording({ dir, parts: parts, render: speak(spoken), encode: encodeStub, canPrune: async () => false })
  assert.equal(exists(clipFile(dir, "Two, changed.")), true, "an unsure crawl deletes nothing")
  await buildRecording({ dir, parts: second, render: speak(spoken), encode: encodeStub, canPrune: async () => { throw new Error("crawl unknown") } })
  assert.equal(exists(clipFile(dir, "One.")), true, "an error deletes nothing")
  const kept = await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub, canPrune: async () => true })
  assert.equal(kept.state, "ready")
  assert.equal(exists(clipFile(dir, "One.")), true)
  assert.equal(exists(old), true, "a clip a current reading uses stays")
  assert.equal(exists(clipFile(dir, "Two, changed.")), false, "an unused clip goes")
  writeFileSync(path.join(dir, CLIPS_DIR, "notes.txt"), "mine")
  assert.equal(await pruneClips(dir, []), 2, "only clips named by a hash are touched")
  assert.equal(exists(path.join(dir, CLIPS_DIR, "notes.txt")), true)
})

test("a failed build prunes nothing", async () => {
  const dir = path.join(scratch, "prune-failed")
  const spoken: string[] = []
  await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub })
  const failing = async () => false
  await assert.rejects(() => buildRecording({ dir, parts: [{ ...(parts[0] as NightPart), script: "New." }], render: failing, encode: encodeStub, canPrune: async () => true }), /could not speak/)
  assert.equal(exists(clipFile(dir, "One.")), true)
  assert.equal(exists(clipFile(dir, "Two.")), true)
})

test("a crawl is complete only when the manifest and the saved readings agree one for one, and a public course needs none", async () => {
  const before = process.env.QUIZ_PRIVATE_DIR
  const root = path.join(scratch, "private")
  process.env.QUIZ_PRIVATE_DIR = root
  const courses = [{ id: "1", examId: "night-test", provider: "private" as const }]
  const lesson = (pageId: string, text: string | null): ManifestLesson => ({ title: `Lesson ${pageId}`, href: `/course_templates/1/documents/${pageId}`, pageId, hash: text === null ? null : textHash(text) })
  const manifest = (lessons: ManifestLesson[], over: Partial<Manifest> = {}) =>
    writeManifest(manifestFile(root, "night-test", "1"), { checkedAt: "2026-11-16T00:00:00.000Z", listing: LISTING_VERSION, complete: true, ...over, lessons })
  try {
    assert.equal(await crawlCompleteFor([{ id: "1", examId: "night-test", provider: "google" }]), true, "a public course needs no crawl")
    assert.equal(await crawlCompleteFor(courses), false, "no manifest yet")
    await savePrivateReading("night-test", "1", { pageId: "11", title: "One", text: "Text one." })
    await savePrivateReading("night-test", "1", { pageId: "12", title: "Two", text: "Text two." })
    await manifest([lesson("11", "Text one."), lesson("12", "Text two.")])
    assert.equal(await crawlCompleteFor(courses), true, "manifest and readings agree")
    await manifest([lesson("11", "Text one."), lesson("12", "Text two.")], { complete: false })
    assert.equal(await crawlCompleteFor(courses), false, "a crawl that has not finished writes complete false, and counts that happen to match do not make it done")
    await manifest([lesson("11", "Text one."), lesson("12", "Text two.")], { complete: undefined })
    assert.equal(await crawlCompleteFor(courses), false, "a manifest made before the complete flag existed")
    await manifest([lesson("11", "Text one."), lesson("12", "Text two."), lesson("13", "Text three.")])
    assert.equal(await crawlCompleteFor(courses), false, "a listed lesson with no saved reading")
    await manifest([lesson("11", "Text one."), lesson("12", "Changed text.")])
    assert.equal(await crawlCompleteFor(courses), false, "a saved reading that no longer matches its hash")
    await manifest([lesson("11", "Text one."), lesson("12", null)])
    assert.equal(await crawlCompleteFor(courses), false, "a lesson with no saved text that still has a saved reading")
    await manifest([lesson("11", "Text one."), lesson("12", "Text two."), lesson("13", null)])
    assert.equal(await crawlCompleteFor(courses), true, "a lesson with no saved text has no reading, so it does not block")
    await manifest([lesson("11", "Text one."), lesson("12", "Text two.")], { listing: 1 })
    assert.equal(await crawlCompleteFor(courses), false, "a manifest made under another listing rule")
    await manifest([lesson("11", "Text one.")])
    assert.equal(await crawlCompleteFor(courses), false, "a saved reading the manifest does not list")
    writeFileSync(manifestFile(root, "night-test", "1"), "{\"checkedAt\":")
    assert.equal(await crawlCompleteFor(courses), false, "a damaged manifest")
  } finally {
    if (before === undefined) delete process.env.QUIZ_PRIVATE_DIR
    else process.env.QUIZ_PRIVATE_DIR = before
  }
})

test("an abandoned say's leftover in the clips folder is cleared by a finished build, a fresh one is left for the build that may own it, and the folder is private", async () => {
  const dir = path.join(scratch, "clip-partials")
  const spoken: string[] = []
  mkdirSync(path.join(dir, CLIPS_DIR), { recursive: true })
  const abandoned = path.join(dir, CLIPS_DIR, `${"c".repeat(64)}.wav.999.partial`)
  const fresh = path.join(dir, CLIPS_DIR, `${"d".repeat(64)}.wav.998.partial`)
  writeFileSync(abandoned, "cut short")
  writeFileSync(fresh, "still being written")
  const longAgo = new Date(Date.now() - 2 * 60 * 60 * 1000)
  utimesSync(abandoned, longAgo, longAgo)
  await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub })
  assert.equal(exists(abandoned), false)
  assert.equal(exists(fresh), true, "a file another server may still be writing is not removed")
  assert.equal(statSync(path.join(dir, CLIPS_DIR)).mode & 0o777, 0o700)
})

test("a clip that is not a WAV is removed and spoken again instead of failing every build", async () => {
  const dir = path.join(scratch, "clip-corrupt")
  const spoken: string[] = []
  mkdirSync(path.join(dir, CLIPS_DIR), { recursive: true })
  writeFileSync(clipFile(dir, "One."), "not a wav at all, but not empty")
  const ready = await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub })
  assert.equal(ready.state, "ready")
  assert.deepEqual(spoken, ["One.", "Two."], "the damaged clip is spoken again with the missing one")
})

test("a recording that is already ready still deletes the clips no reading uses once the crawl check is sure", async () => {
  const dir = path.join(scratch, "ready-prune")
  const spoken: string[] = []
  await buildRecording({ dir, parts: second, render: speak(spoken), encode: encodeStub })
  await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub })
  const stale = clipFile(dir, "Two, changed.")
  assert.equal(exists(stale), true, "no check was sure when the recording was built")
  const before = spoken.length
  await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub, canPrune: async () => false })
  assert.equal(exists(stale), true, "an unsure check deletes nothing")
  await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub, canPrune: async () => true })
  assert.equal(exists(stale), false, "the crawl finished later, so the next look at the ready recording tidies up")
  assert.equal(exists(clipFile(dir, "One.")), true)
  assert.equal(spoken.length, before, "the ready recording is served as it is")
})

test("a ready recording tidies up under the remembered voice: the clips of that voice in use stay and the unused one goes", async () => {
  const dir = path.join(scratch, "ready-prune-voice")
  const spoken: string[] = []
  const voice = async () => VOICE_A
  await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub, voice })
  await buildRecording({ dir, parts: second, render: speak(spoken), encode: encodeStub, voice })
  assert.equal(exists(clipFile(dir, "Two.", VOICE_A)), true, "no check was sure when the recording was built")
  await buildRecording({ dir, parts: second, render: speak(spoken), encode: encodeStub, voice, canPrune: async () => true })
  assert.equal(exists(clipFile(dir, "Two.", VOICE_A)), false, "the reading that no longer exists is tidied up")
  assert.equal(exists(clipFile(dir, "One.", VOICE_A)), true, "a clip in use under the remembered voice is kept")
  assert.equal(exists(clipFile(dir, "Two, changed.", VOICE_A)), true, "the changed reading's clip is kept")
})

test("the recording is joined from the changed reading's new clip, not from the old one", async () => {
  const dir = path.join(scratch, "joined-content")
  const spoken: string[] = []
  const joined: Buffer[] = []
  const capture = async (wav: string, m4a: string) => {
    joined.push(readFileSync(wav))
    writeFileSync(m4a, "audio")
  }
  await buildRecording({ dir, parts, render: speak(spoken), encode: capture })
  await buildRecording({ dir, parts: second, render: speak(spoken), encode: capture })
  const expected = (scripts: string[]) => Buffer.from(joinWavs(scripts.map((script) => tone(script.length))).wav)
  assert.deepEqual(joined[0], expected(["One.", "Two."]))
  assert.deepEqual(joined[1], expected(["One.", "Two, changed."]), "the changed reading's new audio is in the recording, and the old Two. is not")
})

const VOICE_A = "a".repeat(64)
const VOICE_B = "b".repeat(64)

test("a changed Mac voice speaks every reading again, and the old voice's clips are pruned, never mixed in", async () => {
  const dir = path.join(scratch, "voice")
  const spoken: string[] = []
  const first = await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub, voice: async () => VOICE_A })
  assert.deepEqual(spoken, ["One.", "Two."])
  assert.equal(exists(clipFile(dir, "One.", VOICE_A)), true)
  assert.notEqual(clipFile(dir, "One.", VOICE_A), clipFile(dir, "One.", VOICE_B))
  await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub, voice: async () => VOICE_B })
  assert.deepEqual(spoken, ["One.", "Two."], "an existing recording is served as it is, whatever the voice")
  const next = await buildRecording({ dir, parts: second, render: speak(spoken), encode: encodeStub, voice: async () => VOICE_B, canPrune: async () => true })
  assert.notEqual(next.key, first.key)
  assert.deepEqual(spoken, ["One.", "Two.", "One.", "Two, changed."], "a changed script in a new voice speaks every reading in it")
  assert.equal(exists(clipFile(dir, "One.", VOICE_A)), false, "the old voice's clips are pruned once sure")
  assert.equal(exists(clipFile(dir, "One.", VOICE_B)), true)
})

test("the voice is known by its sound, and an unrepeatable or failed voice is not told apart", async () => {
  const speakTone = (byte: number) => async (_text: string, file: string) => {
    writeFileSync(file, tone(byte))
    return true
  }
  const a = await voiceFingerprint(speakTone(1))
  const b = await voiceFingerprint(speakTone(2))
  assert.match(a, /^[0-9a-f]{64}$/)
  assert.notEqual(a, b)
  assert.equal(await voiceFingerprint(speakTone(1)), a, "the same voice gives the same fingerprint")
  let n = 0
  assert.equal(await voiceFingerprint(async (_text, file) => { writeFileSync(file, tone((n += 1))); return true }), "unstable")
  assert.equal(await voiceFingerprint(async () => false), "unknown")
  assert.equal(await voiceFingerprint(async () => { throw new Error("no say") }), "unknown")
})

test("a build that cannot identify the Mac's voice stops with a message and speaks and deletes nothing", async () => {
  const dir = path.join(scratch, "voice-unknown")
  const spoken: string[] = []
  await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub, voice: async () => VOICE_A })
  const before = spoken.length
  await assert.rejects(
    () => buildRecording({ dir, parts: second, render: speak(spoken), encode: encodeStub, voice: async () => UNKNOWN_VOICE, canPrune: async () => true }),
    /could not identify its voice/,
  )
  assert.equal(spoken.length, before, "one failed probe speaks nothing, so no reading is spoken again and none in another voice")
  assert.equal(exists(clipFile(dir, "One.", VOICE_A)), true)
  assert.equal(exists(clipFile(dir, "Two.", VOICE_A)), true)
})

test("an unstable voice is named by a fixed word, and a build in it never deletes a clip", async () => {
  const dir = path.join(scratch, "voice-unstable")
  const spoken: string[] = []
  await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub, voice: async () => UNSTABLE_VOICE })
  await buildRecording({ dir, parts: second, render: speak(spoken), encode: encodeStub, voice: async () => UNSTABLE_VOICE, canPrune: async () => true })
  assert.deepEqual(spoken, ["One.", "Two.", "Two, changed."])
  assert.equal(exists(clipFile(dir, "Two.", UNSTABLE_VOICE)), true)
})

test("a restart or a damaged manifest that needs no speech never asks for the voice, so a Mac that cannot be asked cannot stop it", async () => {
  const dir = path.join(scratch, "voice-not-needed")
  const spoken: string[] = []
  const first = await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub, voice: async () => VOICE_A })
  writeFileSync(path.join(dir, first.key, "manifest.json"), "{\"version\":1,")
  let asked = 0
  const again = await buildRecording({
    dir, parts, render: speak(spoken), encode: encodeStub,
    voice: async () => {
      asked += 1
      return UNKNOWN_VOICE
    },
  })
  assert.equal(asked, 0, "every clip is there under the remembered voice, so the voice is not asked for")
  assert.deepEqual(spoken, ["One.", "Two."], "nothing is spoken again")
  assert.equal(again.key, first.key)
})

test("a build that stopped because the voice could not be identified is tried again and then succeeds", async () => {
  const dir = path.join(scratch, "voice-retry")
  const spoken: string[] = []
  await assert.rejects(() => buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub, voice: async () => UNKNOWN_VOICE }), /could not identify its voice/)
  assert.deepEqual(spoken, [])
  const ready = await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub, voice: async () => VOICE_A })
  assert.equal(ready.state, "ready")
  assert.deepEqual(spoken, ["One.", "Two."])
  assert.equal(readFileSync(path.join(dir, VOICE_FILE), "utf8"), VOICE_A)
})

test("a build that needs no speech and has no remembered voice asks for it once, then remembers it", async () => {
  const dir = path.join(scratch, "voice-forgotten")
  const spoken: string[] = []
  const first = await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub, voice: async () => VOICE_A })
  rmSync(path.join(dir, VOICE_FILE))
  writeFileSync(path.join(dir, first.key, "manifest.json"), "{\"version\":1,")
  let asked = 0
  const ask = async () => {
    asked += 1
    return VOICE_A
  }
  await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub, voice: ask })
  assert.equal(asked, 1, "with no voice remembered the clips cannot be found without it")
  assert.deepEqual(spoken, ["One.", "Two."], "the clips found under the same voice are not spoken again")
  assert.equal(readFileSync(path.join(dir, VOICE_FILE), "utf8"), VOICE_A)
  writeFileSync(path.join(dir, first.key, "manifest.json"), "{\"version\":1,")
  await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub, voice: ask })
  assert.equal(asked, 1, "once remembered, the voice is not asked for again while no speech is needed")
})

test("a build that needs no speech still deletes the clips no reading uses, under the remembered voice", async () => {
  const dir = path.join(scratch, "voice-settled-prune")
  const spoken: string[] = []
  await buildRecording({ dir, parts, render: speak(spoken), encode: encodeStub, voice: async () => VOICE_A })
  const onlyOne = [parts[0] as NightPart]
  let asked = 0
  await buildRecording({
    dir, parts: onlyOne, render: speak(spoken), encode: encodeStub, canPrune: async () => true,
    voice: async () => {
      asked += 1
      return VOICE_A
    },
  })
  assert.equal(asked, 0, "every clip of the remaining reading is there, so the voice is not asked for")
  assert.deepEqual(spoken, ["One.", "Two."])
  assert.equal(exists(clipFile(dir, "One.", VOICE_A)), true)
  assert.equal(exists(clipFile(dir, "Two.", VOICE_A)), false, "the clip of the reading that is gone is deleted")
})
