import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const preload = fileURLToPath(new URL("./google-fetch-fixture.mjs", import.meta.url))

test("google-fetch-fixture.mjs serves original synthetic readings and passes other fetches through", () => {
  const result = spawnSync(process.execPath, ["--import", preload, "--input-type=module", "-e", `
    const root = "https://storage.googleapis.com/cloud-training/cls-html5-courses/GAIL-Chunked/test/course/en/"
    const bundle = {}
    for (const part of ["contentObjects", "articles", "blocks", "components"]) {
      bundle[part] = await (await fetch(root + part + ".json")).json()
    }
    const rise = await (await fetch("https://storage.googleapis.com/cloud-training/cls-html5-courses/test/EN/runtime-data.js")).text()
    const skills = await (await fetch("https://www.skills.google/course_templates/1")).text()
    const ordinary = await (await fetch("data:text/plain,untouched")).text()
    process.stdout.write(JSON.stringify({ bundle, rise, skills, ordinary }))
  `], { encoding: "utf8" })
  assert.equal(result.status, 0, result.stderr)
  const { bundle, rise, skills, ordinary } = JSON.parse(result.stdout)
  assert.equal(bundle.contentObjects.length, 2)
  assert.equal(bundle.contentObjects[0]._id, bundle.articles[0]._parentId)
  assert.equal(bundle.articles[0]._id, bundle.blocks[0]._parentId)
  assert.equal(bundle.blocks[0]._id, bundle.components[0]._parentId)
  assert.match(bundle.components[0].body, /original test text/)
  const encoded = /^__jsonp\("runtime-data\.js","([^"]+)"\)$/.exec(rise)?.[1]
  assert.ok(encoded, "the Rise fixture must be a runtime-data.js payload")
  const course = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))
  assert.deepEqual(course.course.lessons.map((lesson) => lesson.id), ["000000000000000000000001", "000000000000000000000002"])
  assert.equal(skills, "<html></html>")
  assert.equal(ordinary, "untouched")
})
