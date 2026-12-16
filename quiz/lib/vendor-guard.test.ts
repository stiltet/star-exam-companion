import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import { vendors } from "../vendors/registry-data.ts"
import { findLeaks, mayNameVendor } from "./vendor-guard.ts"

const repoRoot = path.join(import.meta.dirname, "..", "..")
const TEXT = /\.(?:ts|tsx|mts|js|mjs|json|md|ya?ml|sh|css|html|txt)$/

// Every file git knows, tracked or not yet committed, that is not ignored: what a clone of this change would hold.
function repoFiles(): { path: string; text: string }[] {
  const list = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: repoRoot, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  return list
    .split("\0")
    .filter((file) => file && TEXT.test(file) && !file.endsWith("pnpm-lock.yaml"))
    .flatMap((file) => {
      try {
        return [{ path: file, text: readFileSync(path.join(repoRoot, file), "utf8") }]
      } catch {
        // A file listed but deleted in the working tree.
        return []
      }
    })
}

test("a vendor's names and hosts appear only in its own folder, the exams and docs/vendors.md", () => {
  const leaks = findLeaks(vendors, repoFiles())
  assert.deepEqual(leaks.map((leak) => `${leak.file}:${leak.line} ${leak.vendor} ${leak.found}`), [])
})

test("docs/vendors.md exists, because the guard exempts it, and it names every field of a vendor manifest", () => {
  const file = path.join(repoRoot, "docs", "vendors.md")
  assert.equal(existsSync(file), true, "the guard's exempt path is a real file")
  const text = readFileSync(file, "utf8")
  // The fields are named in the checklist itself, not anywhere on the page: the text from "The checklist" to the next heading.
  const checklist = /## The checklist\n([\s\S]*?)\n## /.exec(text)?.[1] ?? ""
  assert.notEqual(checklist, "", "docs/vendors.md has a section called The checklist")
  for (const vendor of vendors) for (const key of Object.keys(vendor)) assert.ok(checklist.includes(`\`${key}\``), `the checklist of docs/vendors.md names the manifest field ${key}`)
  // The hosts are read from the register section, not anywhere on the page: the text from its heading to the end or the next heading.
  const register = /## Vendors this app talks to\n([\s\S]*?)(?:\n## |$)/.exec(text)?.[1] ?? ""
  assert.notEqual(register, "", "docs/vendors.md has a section called Vendors this app talks to")
  for (const vendor of vendors) for (const host of vendor.hosts) assert.ok(register.includes(`\`${host}\``), `the vendor register of docs/vendors.md lists the host ${host}`)
})

// A made-up vendor, so the guard is proved by something that is not Google.
const acme = { id: "acme", names: ["AcmeLogo"], hosts: ["learn.acme.test"] }

test("the guard finds a made-up vendor's name and host outside its folder", () => {
  const leaks = findLeaks([acme], [
    { path: "quiz/app/page.tsx", text: "import { AcmeLogo } from 'x'\nconst a = 1\n" },
    { path: "quiz/lib/links.ts", text: "const url = 'https://learn.acme.test/course'\n" },
  ])
  assert.deepEqual(leaks, [
    { vendor: "acme", file: "quiz/app/page.tsx", line: 1, found: "AcmeLogo" },
    { vendor: "acme", file: "quiz/lib/links.ts", line: 1, found: "learn.acme.test" },
  ])
})

test("the guard lets a made-up vendor name itself in its folder, the exams and docs/vendors.md", () => {
  const text = "AcmeLogo learn.acme.test"
  for (const file of ["quiz/vendors/acme/reading/urls.ts", "exams/some-exam/exam.json", "docs/vendors.md"]) {
    assert.equal(mayNameVendor(acme, file), true, file)
    assert.deepEqual(findLeaks([acme], [{ path: file, text }]), [], file)
  }
  assert.equal(mayNameVendor(acme, "quiz/vendors/other/x.ts"), false)
  assert.equal(mayNameVendor(acme, "docs/architecture.md"), false)
})

test("the guard checks every vendor against every file", () => {
  const other = { id: "other", names: ["OtherLogo"], hosts: ["other.example"] }
  const leaks = findLeaks([acme, other], [{ path: "quiz/vendors/acme/x.ts", text: "OtherLogo" }])
  assert.deepEqual(leaks, [{ vendor: "other", file: "quiz/vendors/acme/x.ts", line: 1, found: "OtherLogo" }])
})
