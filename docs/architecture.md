# Architecture

How the app is layered, where vendor-specific code lives, how an exam is stored and what limits the design is built for.
This is the one home for these facts. Slice plans check themselves against it, and a change to it is its own reviewed change.

Status: **draft for the owner's approval.** Where it says "today" it describes `main`; where it says "target" it is the
shape Release 1 builds. Nothing here is built until its slice is approved.

## 1. Layers and the import direction

| Layer | Holds | May import |
|---|---|---|
| core | Exam model, item types, scoring, scheduling, the capability table, validation. Pure functions | Nothing else here. No vendor, React, Node I/O or message catalogue |
| ports | Interfaces: `ReadingSource`, `ProgressSource`, `SpeechProvider`, `ScoreStore`, `Importer`, `CertificationInfo`, `Branding` | core types |
| adapters | Generic implementations: `markdown`, `html-url`, `pdf-text`, `web-speech`, `mac-say`, `sqlite`, `idb`, the CSV, Anki, Quizlet and Markdown importers | ports, core |
| vendors | One folder per vendor, implementing ports (section 2) | ports, core |
| registry | Maps a name in `exam.json` or `reading.json` to an adapter or a vendor. The only place they are listed | adapters, vendors |
| app | Pages, organisms, molecules, atoms (rule 20), route handlers, the service worker | core, ports, registry, messages. Never an adapter or a vendor directly |
| content | `exams/<id>/` and, for private exams, `$QUIZ_PRIVATE_DIR/exams/<id>/` | not code |
| messages | Catalogues (Release 2) | not code |

A unit test reads the import graph and fails when a layer imports one it may not (decision Q30: a small hand-written
test, no new dependency). It lives in `quiz/lib/layers.test.ts` and prints the offending import and the rule it breaks.

### Where today's `quiz/lib` goes

`quiz/lib` is one flat folder of about 100 files today. Release 1 does not reshuffle it all. It moves only what the
vendor boundary and the exam format need, and the import test starts by classifying every file:

| Target layer | Today's files (examples) |
|---|---|
| core | `learn.ts`, `round.ts`, `score.ts`, `questions.ts`, `exam-data.ts`, `outbox.ts` (the pure parts), `page-id.ts` |
| adapters | `pdf-text.ts`, `private-reading.ts`, `say.ts`, `night.ts`, `night-build.ts` |
| vendors/google | `reading.ts`, `rise.ts`, `course-text.ts`, `lesson-text.ts`, `lesson-expand.ts`, `knowledge-check.ts`, `course-error.ts`, `reading-crawl.ts`, `crawl-run-helpers.ts`, `reading-completion.ts`, `reading-path.ts`, `reading-prune.ts`, `fake-lesson-site.ts`, `progress*.ts`, `read-marks*.ts` |
| registry | a new `registry.ts` (R1.4) |

A file whose layer is unclear is named in the R1.4 slice plan, with the owner deciding it. The R1.4 slice plan lists every
file with its target.

## 2. Vendor modules

Every vendor-specific thing is either made generic or lives in its vendor's folder. Google is the only vendor today. A
later vendor (AWS, say) follows the same structure.

```
quiz/vendors/<vendor>/
  vendor.ts           manifest: id, display name, which ports it implements, its names and hosts, brand-guideline link
  certification.ts    schema of this vendor's `certification` block in exam.json
  reading/            the vendor's ReadingSource, and its crawler
  progress/           the vendor's ProgressSource and read marks
  branding/           logo asset and the ExamMark variant
  messages/           vendor strings per locale (Release 2)
  *.test.ts
skills/add-exam/vendors/<vendor>.md    the vendor-only steps of a generic skill
docs/vendors.md                        how to add a vendor: a checklist
```

- `exam.json` names its vendor, optionally. An exam with no vendor is fully generic. The `certification` block is checked
  against the named vendor's schema.
- Commands stay exam-agnostic. `pnpm reading:crawl [exam]` and `pnpm progress:fetch [exam]` dispatch to the exam's vendor.
  For a vendor without that port the command says so, names the generic route and never fails silently. The matching page
  feature stays visible and says what it is waiting for (owner rule: never remove, hide or gate a feature).
- **The guard** is a unit test. It fails when a name or host in a vendor's manifest (for Google: `skills.google`,
  `cloudskillsboost`, `googleapis`, the logo component) appears outside that vendor's folder, `exams/` or `docs/vendors.md`.
  The list belongs to the vendor, so a new vendor brings its own. It marks where vendor code belongs. It is not an
  exception that lets a check pass (decision Q28).
- **Proof the seam is real:** tests use the Google vendor and one made-up vendor, as they use two made-up exams.
- **Trademarks:** vendor names and logos appear only in the vendor's folder and only as its brand guidelines allow. Each
  manifest records the guideline link and states that the app is not affiliated with the vendor.

### Inventory of Google-specific code on `main`

The destination of each item is **made generic** or **moves to `quiz/vendors/google/`**. R1.4 moves the code, R1.6 removes the
identity from the shared pages.

| Item | Where it is today | Destination |
|---|---|---|
| The Google Cloud logo | `components/atoms/google-cloud-logo.tsx` | `vendors/google/branding/`, shown through `ExamMark` |
| Google wording on pages and metadata | `app/layout.tsx`, `app/page.tsx`, `app/about/page.tsx`, `app/manifest.ts`, `components/site-footer.tsx`, `components/demo-banner.tsx` | made generic: read from `exam.json` (title, description, language); the Google part comes from the vendor's branding |
| `certification`, `examPage`, `examGuide`, `learningPath` fields | `PackMeta` in `lib/pack.ts` | one optional `certification` block in `exam.json`, validated by `vendors/google/certification.ts`; the generic `links` stay generic |
| Fallback source table | `lib/sources.ts` | `exams/<id>/sources.json`; the glossary parser stays generic (core) |
| Skills bundle reader | `lib/reading.ts`, `rise.ts`, `course-text.ts`, `lesson-text.ts`, `lesson-expand.ts`, `knowledge-check.ts`, `course-error.ts` | `vendors/google/reading/`, behind `ReadingSource` |
| Crawler and its helpers | `lib/reading-crawl.ts`, `crawl-run-helpers.ts`, `reading-path.ts`, `reading-prune.ts`, `reading-completion.ts`, `fake-lesson-site.ts`, `scripts/reading-*.mts` | `vendors/google/reading/`; the scripts dispatch through the registry |
| Progress fetch and read marks | `lib/progress*.ts`, `read-marks*.ts`, `scripts/progress-*.mts` | `vendors/google/progress/`, behind `ProgressSource` |
| Private readings | `lib/private-reading.ts` | stays generic (an adapter): private text is not Google's |
| The Pages demo branding (decision K7: stays, two exams, Google logo) | `lib/static-demo.ts`, `lib/check-static-packs.ts`, `components/demo-banner.tsx` | stays, now through the vendor's branding |
| Steps in the skills | `skills/add-exam`, `skills/capture-reading`, `skills/progress-fetch` | generic steps stay; Google-only steps go to `skills/add-exam/vendors/google.md` |
| Wording-only mentions | `lib/score.ts`, `lib/round.ts`, `lib/learn.ts`, `lib/night.ts`, `lib/say.ts`, `lib/sw.ts`, `lib/page-id.ts` | made generic in the slice that touches the file; the guard proves none is left |

The guard test is the proof of completeness: a Google name left outside the vendor folder fails it.

## 3. Exam format

An exam is a folder. The folder is the whole exam; the app code holds no exam content.

```
exams/<id>/                      public, committed
$QUIZ_PRIVATE_DIR/exams/<id>/    private, never committed
  exam.json        schemaVersion, id, title, description, language, kind, visibility, vendor?, certification?, homeNotice?
  sections.json    sections with string ids, optional weights (equal split when absent)
  sources.json     the sources, each with a licence and the exam's rule for what is official
  glossary.yaml    one entry per term, each with its source (checked by zod)
  scenes.json      voice scenes: one right answer and 2 to 5 distractors
  study.json       typed items: mcq, recall (Release 1); cloze, order (Release 3)
  reading.json     optional: where the exam's reading comes from
```

- **`schemaVersion`** and a chain of migrators (v1 to v2 to v3). Each migrator has a deep-equal test.
- **zod** is the schema and validation library (Q29). The loader and `pnpm exam:check` share it, and `exam:check` names each
  error exactly ("item q12 has no source").
- **The glossary's home is `exams/<id>/glossary.yaml`** (Q33), one entry per term. The Markdown glossary is migrated by a
  script with a deep-equal proof. The other files stay JSON.
- **Public exams** hold only what may be published: text in the repo's own words with a source, or text whose licence allows it
  (recorded in `sources.json`). Never real exam questions.
- **Private exams** live under `$QUIZ_PRIVATE_DIR/exams/<id>/`, beside the private readings (Q35). The loader lists both roots
  and the app treats them the same. A private exam found inside `exams/` is a validation error. The guards:
  - the Pre-push checks and a unit test refuse a commit that holds a private exam's files or its folder's path
  - the static build refuses a private exam
  - the progress export and `/api/scores` carry item ids and answers, never a private exam's content
  - the service worker caches a private exam's pages only on the device that opened them
  - `pnpm exam:new`, `exam:import` and `/add-exam` ask public or private, and write a private exam to the private root
  - `pnpm exam:move <id> --private|--public` moves one; moving to public runs the source rule and the leak checks first
- **An imported deck** with no licence that allows publishing is imported as a private exam (Q37).

### Capability table

One table in `core` says which feature needs what content, and it generates the "what an exam needs" table in
`docs/exams.md`. An exam that lacks a feature's data still shows the feature and says what it is waiting for. A terms-only
exam gets Flashcards, Glossary, a basic Voice quiz and Progress.

## 4. Copyright, licences and trademarks

No part of the work may break copyright, a licence or a trademark.

- Public exams hold only what may be published (section 3). Translations of exam content follow the same licence rule.
- Private material is never shared, exported or built. Importers ask for the deck's licence and source.
- `exam:check` refuses a public exam whose source has neither a licence nor an own-words statement.
- Vendor names and logos stay in the vendor folder (section 2).
- Every new dependency's licence must be compatible with MIT, and is listed in `NOTICE` where needed. A check fails on a licence it
  does not know (Release 2).
- Voices are the device's or the Mac's own and are never redistributed as audio files.

## 5. Scaling targets

The numbers are the owner's (Q27). A test proves each, inside the test time limits.

| Grows | How it scales | Target proved by |
|---|---|---|
| Exams | Exam data is loaded per request on the server and cached per exam, never in the client bundle | 20 generated exams open within the limits |
| Items per exam | Items are paged through a route handler. The validator runs in linear time | one generated exam of 5,000 items passes `exam:check` and opens every mode |
| Answers | SQLite indexes, progress as a projection (Release 3) | 100,000 saved answers within a stated time |
| Languages | Only the active locale is sent and cached (Release 2) | bundle and cache size do not grow with the number of locales |
| Vendors | The registry plus one folder each | adding the made-up vendor touches only its folder and one registry line |
| Format changes | `schemaVersion` plus migrators | each migrator has a deep-equal test |

## 6. Decision records

| # | Decision | Why | Date |
|---|---|---|---|
| Q29 | zod for the exam schema | one schema serves the loader, `exam:check` and the types | 4 Dec |
| Q30 | A hand-written import-direction test | no new dependency; eight layers are few enough | 4 Dec |
| Q31 | `next-intl` for the app's messages (Release 2) | fits the Next.js app router and server rendering | 4 Dec |
| Q32 | No-literal check = a lint rule plus a scanner, with a pseudo-locale browser test (Release 2) | the lint rule covers JSX; the scanner covers spoken phrases and server messages | 4 Dec |
| Q33 | `glossary.yaml` per exam | one entry per term reads and diffs well, and zod checks it | 4 Dec |
| Q34 | `order` items are answered by tapping the steps in order (Release 3) | no dragging, so it works with a keyboard and a screen reader | 4 Dec |
| Q35 | Private exams under `$QUIZ_PRIVATE_DIR/exams/<id>/` | beside the private readings, so one rule and one guard | 4 Dec |
| Q16 | FSRS scheduler (Release 3) | owner's choice | 4 Dec |
| K1 to K11 | See the plan | | 4 Nov to 4 Dec |
| Q38 | A release branch is served by its own preview service, never the study service | the owner studies on `main` while a release is built | 4 Dec |

## 7. How Release 1 reaches this shape

Each step is its own pull request into the release branch `feat/any-exam`. Refactors and changes never share one (rule 18).

1. **R1.3 refactor**: rename `pack` to `exam` in code, files, docs, scripts and skills.
2. **R1.4 refactor**: move the Google code into `quiz/vendors/google/` behind the ports, with the registry.
3. **R1.4b change**: the vendor guard and the import-direction test.
4. **R1.5 change, then refactor**: the exam format v2 with its schema and loader, then the content migration of all three
   exams, proved by a deep-equal of the loaded data.
5. **R1.6 change**: two made-up exams, no Google identity outside the vendor, `ExamMark`, `<html lang>` and the default exam
   from data.
6. **R1.7 change**: private exams, their guards and `exam:move`.
7. **R1.8 change**: typed items (scene with 2 to 5 distractors, `mcq`, `recall`), the capability table, no dead ends.
8. **R1.9 change**: `exam:new`, `exam:check`, CSV and Markdown import.
