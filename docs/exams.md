# Exams

An exam is everything that makes the quiz the quiz for one exam. It is a folder,
`exams/<id>/`, and the app code holds no exam content. One install serves one exam: set
`QUIZ_EXAM=<id>` (default `generative-ai-leader`) for the exam a fresh install starts with, or
switch it any time at the bottom of the Progress page. The choice is kept in `quiz/active-exam.json`
(git ignores it) and every device follows it. Each switch appends one line to `quiz/exam-switches.log`
(`<ISO time> switched from <old> to <new>`, also ignored by git), beside the choice file; a switch to the exam
already served adds none. If the log cannot be written, the server reports the error and the switch still succeeds.

Adding an exam means adding a folder. No code changes. The steps for a pull request are at the
[end of this page](#add-an-exam-with-a-pull-request).

The `/add-exam <exam name>` skill ([`../skills/add-exam/SKILL.md`](../skills/add-exam/SKILL.md)) does the folder and the lesson
capture for you: it reads the exam's Google Skills learning path with `pnpm reading:path <address>`, writes `reading.json`
in Google's order, captures every lesson and checks the result. It then writes the quiz content (terms, glossary, scenes, study
topics and practice questions) from the exam guide and Google's pages, in stages that each end with `node --test`. Nothing is
invented: content with no official source is left out and named in the exam's `homeNotice` and `notice`.

## The folder

| File | What it holds |
|---|---|
| `exam.json` | `schemaVersion` (2), `id` (the folder name), `title`, `description` (a short description, shown on the home page above Exam Structure), `language` (a language tag such as `en`), `kind` (`certification`, `course`, `school`, `notes` or `other`), `visibility` (`public` in `exams/`, or `private` in the private store: see "Private exams"), `officialSources` (what counts as official for this exam's subject), `vendor` (optional: the id of the vendor the exam belongs to, the name of a folder under `quiz/vendors/` such as `google`, kept as `meta.vendor` for the vendor-specific parts of the app; an exam with no vendor is generic and leaves it out), `certification` (optional: `name` and the https links `examPage`, `examGuide` and `learningPath`, the last being the home page button; an exam with no certification shows no exam page or learning path, and says so where they would be), `achievement` (optional: what the app's author achieved on this exam, `issuer` and `result` such as "Passed October 2026", listed under Certifications on the About page; an exam without one is left out of that list), `keywords` (optional: extra search keywords for the page metadata), `unnumberedLabel` (the Glossary and Flashcards group for a term the guide does not number, such as "Study guide"), `homeNotice` (optional: a plain statement that the exam is unfinished, shown as a yellow note on Home and on each of Study, Practice, Test exam, Glossary, Flashcards and Voice quiz whose data the exam does not have yet), `notice` (optional: the same statement for the online demo's Read Aloud page; an exam with a `notice` may have no glossary entries; the local Read Aloud page computes its own note from the courses it can read), `links` (extra footer links, https only), `notAsked` (optional: glossary terms no scene asks), and `practice` (the Test exam's `questions` and `minutes`, as the real exam's). A key that is not listed is refused. |
| `sections.json` | The exam sections: `[{ id, title, weight, studySections }]`. `id` is the exam-guide section number, `weight` its share in percent (give every section one or none; none splits the exam equally), and `studySections` the ids of the study sections in `study.json` that belong to it. |
| `sources.json` | The sources a glossary entry can cite: `[{ id, title, url, licence? }]`. An entry's `source` starts with one of these ids (`SG p.3` cites `SG`), or holds a link in parentheses. |
| `glossary.yaml` | `validated` (the day the whole glossary was last read against its sources) and `entries`: one per term, `{ term, meaning, guides, source, examNames?, renamed? }`, each with its source: an official page or document. Never invent a definition. `renamed` lists `{ from, to }` pairs, so a renamed product's two entries point at each other. |
| `terms.txt` | Every term the exam guide names, one per line. The validator checks each has a glossary entry and is the answer to a voice scene, even if it is listed in `notAsked`. |
| `scenes.json` | The voice quiz's questions: `id`, `correct`, `distractors` (two to five), `scene`, `constraint`, and optionally `guide` and `course`. |
| `reading.json` | Only for an exam with a course to read aloud: `source` (the vendor module that reads it, which also checks that `path` and `bundleBase` are on its own hosts: an exam whose file it refuses is shown as a named error, and a `source` no vendor reads is refused the same way) and the learning path's courses for Read Aloud, below. |
| `study.json` | `sections` (the Study pages: topics, study Q and A, official docs) and `questions` (the written practice questions). |

Every file is checked against a zod schema (`quiz/lib/exam-schema.ts`) when the exam loads, and an error names the file and the
place, such as `Exam sample: study.json questions.0: correctIndex is past the last option`. An exam folder without a `schemaVersion`
(format 1: `glossary.md`, `sections.md`, `courses.json`) is refused until `pnpm exam:migrate [exam]` upgrades it where it stands to the files above;
with no name it upgrades every format 1 exam in `exams/`. The upgrade is one way: the format 1 files are removed once the new ones are written, so they come
back only from git. It writes a licence on the sources only when `pnpm exam:migrate <exam> ... --licence="<text>"` gives one, and then only for the exams named (only the
author knows what lets the text be published). The licence comes last, and a word after it is refused, so an unquoted licence is never read as exam names. A public exam needs a licence on every source, so `pnpm exam:check` names each source that lacks one, and the
exam stays unfinished until it has one in `sources.json` or is kept private with `pnpm exam:move <exam> --private`.

An exam that has an official course to read aloud has a `reading.json`:
`{ source, path, bundleBase, courses: [{ id, template, title, provider?, folder?, format? }] }`. `path` is
the learning path on Google Skills, `bundleBase` is the public Google Cloud Storage folder that
holds public courses' text, and each course gives its Skills number (`template`) and, unless it uses
the private provider, its folder there. `provider` is omitted for public Google bundles or set to
`"private"` for a course whose pages are saved by the user in a private store on this server. Private
courses do not have a public `folder` or `format`; their captured text is outside the repository and
build output. `QUIZ_PRIVATE_DIR` may point to a different absolute directory; otherwise the OS
app-data directory is used.
A private course is captured by `pnpm reading:crawl [<exam>]`, which saves each lesson straight into the private
store, with no web route: nothing on the network can write a lesson, and the store's folder is mode 0700, readable and writable only by the
user who runs the quiz. Another program running as that same user could edit the folder's files, which is true of every file that user owns and is not
something this app can prevent; the repo owner decided on 13 Nov 2026 to remove the route rather than keep a token that could not stop it. A leftover `.write-token` file in the store's folder from an earlier version can be deleted. At the end of a run that was not stopped, the crawl
removes the saved copy of any lesson that a course walked to its end no longer lists (`pnpm reading:prune` does the same alone). This is permanent: nothing keeps
a copy, and a later crawl cannot bring back text Google has stopped listing, so run `pnpm reading:prune <exam> --dry-run` first, or copy the private folder, when in doubt. Prune trusts only a manifest
from a run that walked the whole course from a lesson list whose card count had settled, with no lesson-like card left unread (untitled, a card of a known reading type whose link is not a lesson page, or a lesson link on a card that is not one of the known reading types), under the current listing rule, and it never prunes a course that lists no lessons. A card of an unknown type with no lesson link is not counted: it cannot hold a saved copy, and counting it would stop courses with new kinds of lab or quiz from ever being pruned. The crawl also keeps a per-course manifest of titles, addresses and
hashes beside the readings, never text. The README's "Private course readings" section describes it, and
[`../skills/capture-reading/SKILL.md`](../skills/capture-reading/SKILL.md) has the steps. A new exam needs no change to
either: the courses come from its `reading.json` entries with `"provider": "private"`.
`reading.json` may also hold `noReading`: `[{ id, template, title, why }]`, the path's courses that have no text to read
(a lab or video course, say). Read Aloud lists them in the one course list, in course order with the readable courses, each marked "No text to read aloud" with its `why`;
opening one shows `why` and a link to the course on Google Skills. Say in `why` only what its Skills page shows: a lab or video course lists no readings, and a course whose readings sit behind a login says so. Their ids continue after the readable courses' ids.
`format` is absent for a course stored as four JSON files, and `"rise"` for one Google stores as a single
`runtime-data.js` (its `folder` then ends where that file is, such as `T-XXXX/v1.0.0/EN`). A scene's optional `course` names one of those ids. An exam with no course to read has no `reading.json`: its Read Aloud page then says so and links to the learning path, rather than disappearing.

### Shapes of the data files

`scenes.json` is a list. Each scene: `id` (unique), `correct` (a glossary term), `distractors`
(two to five other glossary terms), `scene` (a short situation), `constraint` (the one fact that decides
it) and optionally `guide` and `course`. The scene's section comes from the `guides` list of the
correct term's glossary entry. A term whose entry has `guides: []` needs `"guide": "3.1"` (its exam-guide
section) on every scene that asks it, or the exam test fails with "its guide section is not in
sections.json".

`study.json` is `{ sections, questions }`:

- `sections`: one per exam section, `{ id, title, weight, description, topics }`. Each topic is
  `{ id, title, officialDocs: [{ title, url }], concepts, examFocus, traps, studyQA }`, where
  `studyQA` is `[{ question, answer, officialSource }]`. Every `id` is listed in the `studySections` of a section in
  `sections.json`.
- `questions`: the written practice questions, `{ id, sectionId, topicId, question, options` (four),
  `correctIndex, explanation, whyOthersWrong` (three, one per wrong option)`, officialDoc,
  difficulty }`. Build each from facts a topic already cites.

## What each feature needs

A feature whose content the exam has not written still has its page, and the page says what it is waiting for. This table is generated from `quiz/lib/capabilities.ts`, which a test keeps equal to it.

<!-- needs-table START (generated from lib/capabilities.ts) -->

| Feature | Page | Plays | Needs from the exam |
|---|---|---|---|
| Study | `/study` | none | the sections and topics in `study.json` |
| Glossary | `/glossary` | none | the entries in `glossary.yaml` |
| Flashcards | `/flashcards` | recall | the entries in `glossary.yaml` |
| Voice quiz | `/voice` | scene | the scenes in `scenes.json`, whose terms are in the glossary |
| Practice | `/practice` | scene, mcq | scenes in `scenes.json` or written questions in `study.json` |
| Test exam | `/exam` | scene, mcq | scenes in `scenes.json` or written questions in `study.json` |
| Read Aloud | `/read` | none | the courses in `reading.json` |
| Progress | `/progress` | none | nothing |

<!-- needs-table END -->

## The rules an exam follows

- Every glossary entry names an official source, and a changed entry is checked against that page.
- A scene never names its own answer, and each answer is a glossary term.
- Section weights add up to 100.
- A vendor's course text, PDFs and logos are not copied in beyond what its licence and brand guidelines allow (the vendor's own page, `docs/vendors.md`, says which).

## Private exams

An exam is public or private. A **public** exam is committed in `exams/<id>/`. A **private** exam is never committed, built or published: it
lives in `$QUIZ_PRIVATE_DIR/exams/<id>/`, beside the private readings, on the machine that holds the store (without `QUIZ_PRIVATE_DIR`, the
operating system's data folder, as for the readings). The quiz lists both kinds together and studies them the same way.

- `exam.json` says `visibility`, and the folder it is in must agree, both ways: a private exam inside `exams/`, or a public one in the
  store, is not listed and is refused when loaded. An id found in both roots is refused too.
- The store must be outside the repository. A store inside one, or in a folder with a `.git`, gives no private exams, and neither does a store
  whose `exams` folder is a link into one. The name `exams` is the store's own folder, so no exam can be called that.
- The online demo is built from `exams/` alone: `scripts/build-pages.sh` refuses a private exam inside `exams/`, never reads the store's
  exams, and fails if a private exam's text is found in a source file.
- `pnpm exam:move <exam> --private` or `--public` moves an exam between the two and rewrites its `visibility`. A move to public first
  checks that every source in `sources.json` says what lets it be published (a `licence`, or "own words" when the text is the author's
  own) and that no private reading text or store path is in the exam, and refuses on any problem. The exam is copied to a staging folder
  beside its destination, every check runs on that copy, and only then is it renamed into place and the old folder removed, so a
  failed move leaves the exam where it was and the checks cover exactly what is published. A private exam's folders and files are
  made readable by their owner alone. A move to private of an exam that was committed leaves its removal to commit, and earlier
  commits still hold it. `pnpm exam:migrate` takes exam names only and refuses any option.

## Making an exam from a deck

Three commands make and check an exam without writing the files by hand. Each makes the exam **private** unless it says otherwise, so a
deck whose licence does not allow publishing is never committed (decision Q37).

```bash
pnpm exam:new <id> --title "<title>" [--kind school] [--language en] [--official "<what counts as official>"]
pnpm exam:import <file> --id <id> --title "<title>" --source-title "<where the deck comes from>" --source-url <https address> --licence "<licence, or own words>" [--format csv|markdown] [--public]
pnpm exam:check [<id>]
```

- `exam:new` makes an empty private exam that says it is unfinished, ready to fill in.
- `exam:import` reads a deck of terms and meanings. **CSV**: a first row names the columns, at least `term` and `meaning` (`front` and `back`,
  or `definition`, work too) and optionally `source` and `section`; commas, tabs or semicolons separate the cells, so a spreadsheet, Quizlet
  or Anki export that has a header row works. **Markdown**: `# Section`, then `## Term` with its meaning on the lines below, and an
  optional `Source: ...` line. Each card becomes a glossary entry that cites the deck's source (a card's own `source` is added after it,
  as `Deck, p.2`), so `--source-title`, `--source-url` and `--licence` are mandatory. The sections of the deck become the exam's sections.
  A deck gives Flashcards and the Glossary; the pages that need scenes, written questions or study topics say what they wait for
  (the table above) until the exam has them. `--public` is refused unless the licence lets the text be published (not `none`,
  `unknown`, `all rights reserved`).
- `exam:check` names every problem of one exam, or of every exam on the server, public and private: a glossary entry with no source or one
  `sources.json` does not list, a term twice, a scene whose answer is not a glossary term or that names its own answer, a `terms.txt`
  term with no entry, a question id twice, study sections that no section lists, a visibility that disagrees with the folder, and, for a public exam, a source with no
  licence. `exam:new` and `exam:import` run the same check before they keep the exam, and remove it again when it fails.

The three shipped exams cite their sources as `own words`: their text is written in the repository's own words, with a link to the page
each entry comes from.

## Checking an exam

`pnpm exam:check` is the quick check, and it runs in a unit test for every shipped exam. `node --test` runs the exam validator over every folder in `exams/`. It names the file and the
line that fails. An exam is ready when the whole run passes and `pnpm build` succeeds
with `QUIZ_EXAM=<id>`. The validator rejects private-reading directories and stored-record shapes
inside an exam. `scripts/build-pages.sh` also checks the exam, app and demo source trees against all
private records before exporting, including records from removed exams; the demo has no
Read Aloud routes or service worker.

## Running an exam

```bash
QUIZ_EXAM=<id> pnpm dev
```

Each exam keeps its own scores file, `quiz/scores-<id>.jsonl`, its own backups
(`quiz/scores-backups/scores-<id>-<time>.jsonl`) and its own browser storage, all named after the
exam, so two exams never mix answers and a copied file says which exam it is. An install that
studied before exams were named finds its old `quiz/scores.jsonl` and browser data moved to the
Generative AI Leader names the first time it runs, with a backup copy first. Night reading places
and cached recordings also belong to an exam. An older, unlabelled Night recording is assumed to
be Generative AI Leader's and remains available offline. An older Night page that does not name its
exam is refused a different exam's recording and asks to be reloaded, so it cannot store that
recording under the old unlabelled name.

The move to exam-named files is one way. To go back to an older build, copy
`quiz/scores-backups/scores-generative-ai-leader-before-exam-names.jsonl` to `quiz/scores.jsonl`.
Answers still waiting on a device sit under exam-named browser keys (for example
`quiz-outbox-generative-ai-leader`), which an older build cannot read: let each device sync before
you roll back. An older build cannot read a newly stored, exam-named Night recording either; store
it again after rolling back. If you roll back and later upgrade again, the plain `quiz/scores.jsonl` an older build wrote
is merged into `quiz/scores-generative-ai-leader.jsonl` by answer id at the first start, and moved to
`quiz/scores-backups/`. A device queue (answers waiting to send, refused answers and their reasons) that
holds text the app cannot read is kept, not deleted, under the same browser key with `-unreadable` added; a second, different unreadable text goes to `-unreadable-2`, then `-3`. Nothing removes these backups but clearing the site's data.

## Add an exam with a pull request

You need git and [Node 22](https://nodejs.org) with pnpm. No app code changes, only a new folder.

1. **Fork and branch.** Fork the repository on GitHub, clone your fork, and make a branch named
   `feat/exam-<id>`, where `<id>` is the exam's short name in lower case with hyphens, such as
   `data-engineer`.
2. **Copy an exam.** Copy the folder of a finished exam and name it `<id>`:

   ```bash
   cp -R exams/generative-ai-leader exams/<id>
   ```

3. **Fill in the files**, from the table above. Start with `exam.json` (names, links, the exam's real
   length) and `sections.json` (the exam guide's sections and their weights). Then write the glossary,
   the scenes and the study topics from the exam's own official sources (the kind `officialSources` in `exam.json` says counts as official). `id` in
   `exam.json` must be the folder name. If the exam has no official course to read aloud, delete
   `reading.json`.
4. **Check it.** Install, then run the tests. The exam test names the file and row that breaks a rule:

   ```bash
   pnpm install
   ```

   ```bash
   node --test
   ```

5. **Look at it.** Start the quiz on your exam and click through Study, Practice, Voice Quiz and the
   Exam:

   ```bash
   QUIZ_EXAM=<id> pnpm dev:local
   ```

   If you ever switched exams on the Progress page of this checkout, that choice wins over `QUIZ_EXAM`: delete
   `quiz/active-exam.json` first, or switch on Progress. A chosen exam that is gone, has a file that stops
   loading, or has a glossary that does not parse is never replaced by another exam: every page says which exam
   was asked for and what is wrong, and the switch refuses such an exam. Repair the exam, or delete
   `quiz/active-exam.json`.

6. **Open the pull request** against `main`. Change only `exams/<id>/` and, if you want it listed, one
   row in the README's *Choose your exam* table. Say in the description which exam it is, link its
   exam guide, and tick the checklist below.

### The checklist

- [ ] Every glossary entry has a source listed in `sources.json`, an official source of this exam as `officialSources` defines it,
      and its meaning was checked against that source.
- [ ] Scenes are decisions with one binding constraint. A scene never names its own answer, and the
      two to five wrong options are real terms from the glossary.
- [ ] `sections.json` weights add up to 100, and `terms.txt` lists every term the exam guide names.
- [ ] No copied course text, PDFs or logos. Short summaries in your own words, with links.
- [ ] `node --test` passes.
- [ ] No names, contact details, scores or other personal data in any file.

An exam that is not finished is welcome as long as it passes `node --test`: list only the terms you
have covered in `terms.txt`, set `homeNotice` and `notice` in `exam.json` to a plain statement of what is missing (the
quiz shows `homeNotice` on Home and on the pages whose data is missing), and say the same in the pull request. Remove both
when nothing is missing. Keep a pull request to one exam; split a large exam into one pull
request per file group (for example glossary and scenes first, study data after). A maintainer reviews the
content against the sources the exam cites, and runs the full gate before merging.
