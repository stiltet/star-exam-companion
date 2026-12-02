import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { crawlProfileFolder, progressOutFolder, progressPort, progressProfileFolder, wrongProfileReason } from "./progress-settings.ts"

// The settings progress-browser and progress-login use. The progress commands must never share a browser, a profile or a port with the reading crawl, which signs in with another account.

async function withEnv(env: Record<string, string | undefined>, body: () => void): Promise<void> {
  const before: Record<string, string | undefined> = {}
  for (const key of Object.keys(env)) before[key] = process.env[key]
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  try {
    body()
  } finally {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

const clean = { PROGRESS_PROFILE_DIR: undefined, READING_PROFILE_DIR: undefined, PROGRESS_CDP_PORT: undefined, READING_CDP_URL: undefined, PROGRESS_OUT_DIR: undefined }

test("progress-browser: by default the progress profile, port and folder are not the crawl's", async () => {
  await withEnv(clean, () => {
    assert.notEqual(progressProfileFolder(), crawlProfileFolder())
    assert.match(progressProfileFolder(), /progress-profile$/)
    assert.match(crawlProfileFolder(), /cft-profile$/)
    assert.equal(progressPort(), 9333)
    assert.match(progressOutFolder(), /progress$/)
    assert.equal(wrongProfileReason(), null)
  })
})

test("progress-browser: the settings replace the defaults, and a shared profile or a shared port is refused", async () => {
  await withEnv({ ...clean, PROGRESS_PROFILE_DIR: "/scratch/a", READING_PROFILE_DIR: "/scratch/b", PROGRESS_CDP_PORT: "40111", PROGRESS_OUT_DIR: "/scratch/out" }, () => {
    assert.equal(progressProfileFolder(), "/scratch/a")
    assert.equal(progressPort(), 40111)
    assert.equal(progressOutFolder(), "/scratch/out")
    assert.equal(wrongProfileReason(), null)
  })
  await withEnv({ ...clean, PROGRESS_PROFILE_DIR: "/scratch/a", READING_PROFILE_DIR: "/scratch/a" }, () => {
    assert.match(wrongProfileReason() ?? "", /crawl's profile folder/)
  })
  for (const bad of ["abc", "0", "80", "70000", "9333.5"]) {
    await withEnv({ ...clean, PROGRESS_CDP_PORT: bad }, () => {
      assert.match(wrongProfileReason() ?? "", /not a port number/, bad)
    })
  }
  await withEnv({ ...clean, PROGRESS_CDP_PORT: "9222" }, () => {
    assert.match(wrongProfileReason() ?? "", /crawl's port/)
  })
  await withEnv({ ...clean, PROGRESS_CDP_PORT: "40222", READING_CDP_URL: "http://127.0.0.1:40222" }, () => {
    assert.match(wrongProfileReason() ?? "", /crawl's port/)
  })
})

test("progress-browser guards against the crawl's real defaults: the folder name and the port are still the ones reading-browser uses", () => {
  // The guard copies two facts from the crawl's file. If the crawl changes either, this fails and the guard is updated with it.
  const crawl = readFileSync(new URL("../scripts/reading-browser.mts", import.meta.url), "utf8")
  assert.match(crawl, /"cft-profile"/)
  assert.match(crawl, /READING_CDP_URL \|\| "http:\/\/127\.0\.0\.1:9222"/)
  assert.match(crawl, /process\.env\.READING_PROFILE_DIR/)
})
