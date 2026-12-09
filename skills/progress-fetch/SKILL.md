---
name: progress-fetch
description: Read the learner's own progress on every exam's Google Skills learning path, read-only, into private JSON files. Use when the user asks to fetch, refresh or check their course progress, or to sign in once for it.
---

# Progress fetch

Reads the percent bar and done tick of every course and lab on each exam's learning path, then every unit and the quiz inside each course (from the course's own page), and writes one private file per exam,
outside the repository. The command uses no AI and no tokens. This skill is the steps around it, so any AI tool or a person can
follow it. It never opens a lesson or lab page, nor a quiz that is not completed (Google counts an opened lesson as completed); it opens a completed quiz only to read its score.

**It uses the learner's real account, in a browser profile of its own.** That profile is separate from the capture commands' profile,
which uses another account. An agent never runs the sign-in step: it opens a window, and only the learner signs in.

## Steps

1. **Sign in, once.** The learner runs `pnpm progress:login`, presses Sign in, then Sign in with Google, chooses their account, and
   closes the window on the Google Skills home page, never on a lesson. Nobody types a password for them.
2. **Fetch.** An agent runs `pnpm progress:fetch <exam>` for the current exam only, never with no argument: the current exam's id is the
   `exam` value in `quiz/active-exam.json`. Without an argument the command covers every exam whose `exam.json` names a learning path, which
   is for the learner to run by hand.
   It runs headless. Close the login window first: an open window holds the profile.
3. **Read the result.** Each run prints one block per exam: a line with the number of activities and how many are done, then each course with its units and quiz under it, and writes
   `<exam id>.json` in the progress folder (`PROGRESS_OUT_DIR`, default `star-exam-companion/progress` in the application-data folder):
   `{ "fetchedAt", "exam", "path", "account": "real", "activities": [ { "name", "kind", "percent", "done", "units": [ { "name", "kind", "done", "score" (a completed quiz only) } ] } ] }`. The file holds no address.

Each run also marks the exam's video-only Read Aloud pages as read when their unit is done on Google Skills: it adds saved "read" lines
to the exam's scores file with the time of the run, and prints one line per course with the number marked. It never unmarks a page, never
touches a page already read, never marks a page that has text, pairs a repeated title by position, and leaves those pages unmarked when the title appears a different number of times as pages and as units or the page order of a private copy is not proven (a quiz or a lab is never a reading page's unit). To read the course text it asks Google's public course files without the account (no lesson page is opened). Run it while the quiz is not saving answers; a mark is undone only by removing its line from `scores-<exam id>.jsonl`.

## Stops

- No signed-in account can be confirmed: the command stops with one line, opens no learning
  path page and writes nothing. Run step 1 again with the right account.
- Chrome already holds the profile: close the login window, or stop a fetch that is still running (a headless one has no window:
  `pkill -f progress-profile`), then run the command again.
- The grid and the list view disagree, or a card cannot be read: that exam stops with the reason and the others still run; the exit code is 1.
