# Adding a vendor

A vendor is the organisation behind a set of exams: its own certification pages, its learning site, its logo and its rules for what may
be copied. Everything specific to one vendor lives in `quiz/vendors/<vendor>/`, behind a manifest and the registry
([`architecture.md`](architecture.md), sections 1 and 2). This page is the checklist. Google is the vendor that exists today, and its folder
`quiz/vendors/google/` is the worked example: read it beside this page.

Nothing here is needed for an exam with no vendor. Such an exam is fully generic and says so (no brand, no affiliation, no
learning site). Add a vendor only when exams need something that is true of one organisation alone.

## The checklist

1. **Pick the id.** Lower case words joined by hyphens, such as `acme`. It is the folder name, the `vendor` value in `exam.json`, and
   the `source` value in `reading.json`.
2. **Write the manifest**, `quiz/vendors/<id>/vendor.ts`, of the type `VendorManifest` in `quiz/lib/vendor.ts`:
   - `id`, and `name`, shown wherever the app says whose course, logo or progress it is;
   - `ports`, the parts of the app the vendor supplies: `reading`, `progress`, `branding`;
   - `names` and `hosts`: every distinctive name, component name and host of the vendor. The vendor guard (below) refuses these
     anywhere outside the vendor's folder, `exams/` and this page;
   - `brandGuidelines`, an `https` link to the vendor's brand rules, read before any logo is added;
   - `branding`, the words the pages use about the vendor and its exams (footer statement, About page opening, what an answer is
     checked against, the learning site's name). Every field is required, so no page falls back to another vendor's words.
3. **Register it**, in the one place vendors are listed: add the manifest to `vendors` in `quiz/vendors/registry-data.ts`. If the
   vendor supplies a reading source, add its check of `reading.json` to `readingChecks` in `quiz/vendors/registry.ts` and export what
   the app calls from there. The app never imports a vendor's folder directly.
4. **Add only what the ports need.**
   - `reading/`: how the vendor's course text is fetched and parsed, the hosts a course may come from (`hosts.ts`), and its crawler.
   - `progress/`: how the learner's own progress is read, and the read marks it writes.
   - `branding/`: the logo (only if the brand guidelines allow it) and the vendor's mark component.
   - `legacy/`: only if the vendor had an older exam format to migrate.
   Each has its own `*.test.ts` beside it, on made-up data. No test reads a signed-in site or the machine's private store.
5. **Name the vendor in its exams.** In each exam's `exam.json`: `"vendor": "<id>"`, and the `certification` block the vendor's
   schema asks for. The sources of every entry still go in `sources.json` with a licence (`docs/exams.md`).
6. **Run the checks that fence a vendor in.** `pnpm exam:check` for every exam of the vendor, and the unit tests: the vendor guard
   (`quiz/lib/vendor-guard.test.ts`), the layer test (`quiz/lib/layers.test.ts`: a vendor imports no app code, no registry and no
   other vendor) and the registry test (`quiz/lib/vendor.test.ts`: ids unique, hosts well formed, every port present).
7. **Pin the words in the vendor's own folder.** A test in `quiz/vendors/<id>/vendor.test.ts` states the exact words and hosts the
   exams show (the vendor's folder is the one place that may name them), and the browser tests read the same manifest.

## What a vendor must not do

- Put its name, host or logo anywhere outside its folder, `exams/` and this page. A hit is moved behind the vendor or made generic;
  the guard has no exemption list.
- Import the app, the registry, the scripts or another vendor.
- Copy text its licence does not allow into `exams/` or the repository. Course text read from a learning site stays in the private
  store of the machine that fetched it.
- Reach a private exam, a private reading or the machine's signed-in browser profile from code that runs in the demo build.

## Vendors this app talks to

One row per vendor, so what leaves or lands on a machine is written down in one place. Add a row in the same change as the vendor.

| Vendor | Hosts the app reads | Where data lands | Relationship |
|---|---|---|---|
| Google (`quiz/vendors/google/`) | `skills.google`, `cloudskillsboost.google`, `googleapis.com` | Course text read from the learning site stays in the private store of the machine that fetched it: by default `private-reading` in the app's data folder, or the folder `QUIZ_PRIVATE_DIR` names. The learner's own progress is read from a signed-in browser profile the app keeps in its data folder (`progress-profile`) and written under `progress/` there. Video-only pages read from that progress are marked read in the exam's own scores file, `quiz/scores-<exam>.jsonl`, which is never committed. | The Mac itself requests the learning site's pages and the course files on `googleapis.com` when a course is captured or progress is fetched, the progress through a browser the app starts with the learner's signed-in profile. Nothing from the scores or the private store is sent to the vendor. Not affiliated. The brand guidelines are linked from the manifest and no logo is used beyond them. |
