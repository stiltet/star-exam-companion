import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { appDataFolder, privateStoreRoot } from "../../../lib/exam-roots.ts"
import { SITE_DEFAULT } from "../reading/site.ts"
import { crawlProfileFolder, insideCheckout, progressCardsWaitMs, progressOutFolder, progressPort, progressProfileFolder, skillsHost, wrongProfileReason } from "./progress-settings.ts"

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
  const crawl = readFileSync(new URL("../../../scripts/reading-browser.mts", import.meta.url), "utf8")
  assert.match(crawl, /return path\.join\(appDataFolder\(\), "cft-profile"\)/)
  assert.match(crawl, /export const ENDPOINT = process\.env\.READING_CDP_URL \|\| "http:\/\/127\.0\.0\.1:9222"/)
  // The crawl and the progress browser take their default site from the same constant, so they cannot disagree.
  assert.match(crawl, /export const SITE = process\.env\.READING_SITE \|\| SITE_DEFAULT/)
  const site = process.env.READING_SITE
  delete process.env.READING_SITE
  try {
    assert.equal(skillsHost(), new URL(SITE_DEFAULT).host)
  } finally {
    if (site !== undefined) process.env.READING_SITE = site
  }
  assert.match(crawl, /if \(process\.env\.READING_PROFILE_DIR\) return process\.env\.READING_PROFILE_DIR/)
})

test("a link to the crawl's profile is the crawl's profile, and the cards wait setting ignores anything that is not a positive number", async () => {
  const base = mkdtempSync(path.join(tmpdir(), "progress-settings-"))
  try {
    mkdirSync(path.join(base, "crawl"))
    symlinkSync(path.join(base, "crawl"), path.join(base, "link"))
    await withEnv({ ...clean, PROGRESS_PROFILE_DIR: path.join(base, "link"), READING_PROFILE_DIR: path.join(base, "crawl") }, () => {
      assert.match(wrongProfileReason() ?? "", /crawl's profile folder/)
    })
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
  for (const [value, expected] of [[undefined, 30_000], ["2000", 2000], ["abc", 30_000], ["0", 30_000], ["-5", 30_000], ["", 30_000]] as const) {
    await withEnv({ PROGRESS_CARDS_WAIT_MS: value }, () => {
      assert.equal(progressCardsWaitMs(), expected, String(value))
    })
  }
})

test("a profile that is a link to a crawl profile not yet created is still the crawl's profile", async () => {
  const base = mkdtempSync(path.join(tmpdir(), "progress-settings-"))
  try {
    symlinkSync(path.join(base, "crawl-later"), path.join(base, "link"))
    await withEnv({ ...clean, PROGRESS_PROFILE_DIR: path.join(base, "link"), READING_PROFILE_DIR: path.join(base, "crawl-later") }, () => {
      assert.match(wrongProfileReason() ?? "", /crawl's profile folder/)
    })
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test("a profile or output folder inside a repository checkout is refused, also through a link", async () => {
  const base = mkdtempSync(path.join(tmpdir(), "progress-settings-"))
  try {
    mkdirSync(path.join(base, "checkout", ".git"), { recursive: true })
    mkdirSync(path.join(base, "elsewhere"))
    symlinkSync(path.join(base, "checkout"), path.join(base, "elsewhere", "link"))
    for (const inside of [path.join(base, "checkout", "profile"), path.join(base, "elsewhere", "link", "profile")]) {
      await withEnv({ ...clean, PROGRESS_PROFILE_DIR: inside }, () => {
        assert.match(wrongProfileReason() ?? "", /inside a repository checkout/, inside)
      })
      assert.equal(insideCheckout(inside), true, inside)
    }
    assert.equal(insideCheckout(path.join(base, "elsewhere", "plain")), false)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test("a malformed crawl address is a clear refusal, not a crash", async () => {
  await withEnv({ ...clean, READING_CDP_URL: "not a url" }, () => {
    assert.match(wrongProfileReason() ?? "", /READING_CDP_URL is not an address/)
  })
})

test("the private store and both browser profiles sit in the one per-user data folder", async () => {
  await withEnv({ ...clean, QUIZ_PRIVATE_DIR: undefined }, () => {
    const base = appDataFolder()
    assert.equal(privateStoreRoot(), path.join(base, "private-reading"))
    assert.equal(progressProfileFolder(), path.join(base, "progress-profile"))
    assert.equal(crawlProfileFolder(), path.join(base, "cft-profile"))
  })
})
