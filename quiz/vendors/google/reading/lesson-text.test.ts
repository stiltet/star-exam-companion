import assert from "node:assert/strict"
import test from "node:test"
import { cleanLessonText, isNoiseLine, splitKnowledgeCheck } from "./lesson-text.ts"

// Every line below is made up.

test("the skip link, step numbers, bullets and stray marks are removed", () => {
  const text = ["SKIP TO LESSON", "1", "A made-up heading for a lesson", "•", ".", ")", "A made-up sentence that stays in the reading.", "2"].join("\n")
  assert.equal(cleanLessonText(text), "A made-up heading for a lesson\nA made-up sentence that stays in the reading.")
})

test("icon names, player and quiz buttons and progress labels are removed", () => {
  for (const line of ["touch_app", "play_arrow", "arrow_forward", "add", "Click to flip", "Show Feedback", "TAKE AGAIN", "SUBMIT", "Reset", "0% COMPLETE", "(opens in a new tab)", "Proprietary + Confidential", "B"]) {
    assert.equal(isNoiseLine(line), true, line)
  }
})

test("real lines stay: headings, short words, code and sentences", () => {
  for (const line of ["Summary", "Key takeaway", "Cloud Run", "spec:", "}", "kubectl get pods", "A made-up sentence, with a comma.", "Step 1", "Pod"]) {
    assert.equal(isNoiseLine(line), false, line)
  }
  assert.equal(cleanLessonText("Alpha line\n\nBeta line"), "Alpha line\nBeta line")
})

test("the rest of a sentence after a link rejoins the line before it", () => {
  assert.equal(cleanLessonText("It uses a made-up tool\n. While it helps, it is slow.\nNext line."), "It uses a made-up tool. While it helps, it is slow.\nNext line.")
  assert.equal(cleanLessonText("See the made-up page\n, which is short.\n; and more."), "See the made-up page, which is short.; and more.")
})

test("lines that only look like a continuation stay apart", () => {
  assert.equal(cleanLessonText("Made-up intro\n.NET is a made-up name\n...and so on"), "Made-up intro\n.NET is a made-up name\n...and so on")
  assert.equal(cleanLessonText(". Starts the text"), ". Starts the text")
})

test("(opens in a new tab) is never read, whether it is a line or ends a link's words", () => {
  assert.equal(cleanLessonText("Review the data-sharing policies (opens in a new tab) - LINK -.\nNext"), "Review the data-sharing policies - LINK -.\nNext")
  assert.equal(cleanLessonText("A made-up page (Opens in a new page) here\n(opens in a new tab)"), "A made-up page here")
})

test("a link marker stays in its line, and a skip link with a marker is still removed", () => {
  assert.equal(cleanLessonText("See the made-up guide - LINK - and more words."), "See the made-up guide - LINK - and more words.")
  assert.equal(cleanLessonText("SKIP TO LESSON - LINK -\nFirst line"), "First line")
})

test("(opens in a new tab) is removed whatever spaces or line breaks sit inside it", () => {
  assert.equal(cleanLessonText("A made-up page (opens in a new tab)\nNext"), "A made-up page\nNext")
  assert.equal(cleanLessonText("A made-up page (opens in a new\ntab) and more\nNext"), "A made-up page and more\nNext")
  assert.equal(cleanLessonText("A made-up page [Opens in a new window]."), "A made-up page.")
})

test("an opening bracket that is missing does not keep the text", () => {
  assert.equal(cleanLessonText("A made-up page opens in a new tab)\nNext"), "A made-up page\nNext")
  assert.equal(cleanLessonText("Cloud Shell opens in a new tab on its own."), "Cloud Shell opens in a new tab on its own.")
})

test("removing the note never joins the line before it to the line after it", () => {
  assert.equal(cleanLessonText("First made-up line\nopens in a new tab)\nSecond made-up line"), "First made-up line\nSecond made-up line")
})

test("a marker on a line of its own joins the words of its link, and none of the words are lost", () => {
  assert.equal(cleanLessonText("Register and select\n - LINK - whether to sit it.\nReview exam terms\n - LINK - and data policies\n - LINK -.\nNext line"), "Register and select - LINK - whether to sit it.\nReview exam terms - LINK - and data policies - LINK -.\nNext line")
})

test("a marker after a skipped interface line goes with it", () => {
  assert.equal(cleanLessonText("Real made-up line\nSKIP TO LESSON\n - LINK -\nNext line"), "Real made-up line\nNext line")
})

test("a web address is never kept: one becomes - LINK -, several - LINKS -, with or without the marker after each", () => {
  assert.equal(cleanLessonText("Add the page: https://example.test/a."), "Add the page: - LINK -.")
  const text = ["Add these:", "https://example.test/a", " - LINK -", "https://example.test/b - LINK -", "Done."].join("\n")
  assert.equal(cleanLessonText(text), "Add these: - LINKS -\nDone.")
  assert.equal(cleanLessonText("Go to https://example.test/a, then https://example.test/b."), "Go to - LINK -, then - LINK -.")
})

test("the knowledge check is split from the lesson, and the key takeaway after it stays", () => {
  const text = ["Teaching line.", "Knowledge check", "A made-up question?", "Option one", "Incorrect", "Key takeaway", "Remember this."].join("\n")
  assert.deepEqual(splitKnowledgeCheck(text), { before: "Teaching line.", after: "Key takeaway\nRemember this." })
  assert.deepEqual(splitKnowledgeCheck("Teaching line.\nKnowledge check\nQuestion?\nOption"), { before: "Teaching line.", after: "" })
  assert.equal(splitKnowledgeCheck("Teaching line. A knowledge check helps."), null)
})
