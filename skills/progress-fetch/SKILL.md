---
name: progress-fetch
description: Read the learner's own progress on every exam's Google Skills learning path, read-only, into private JSON files. Use when the user asks to fetch, refresh or check their course progress, or to sign in once for it.
---

# Progress fetch

Reads the percent bar and done tick of every course and lab on each exam's learning path and writes one private file per exam,
outside the repository. The command uses no AI and no tokens. This skill is the steps around it, so any AI tool or a person can
follow it. It never opens a lesson (Google counts an opened lesson as completed).

**It uses the learner's real account, in a browser profile of its own.** That profile is separate from the capture commands' profile,
which uses another account. An agent never runs the sign-in step: it opens a window, and only the learner signs in.

## Steps

1. **Sign in, once.** The learner runs `pnpm progress:login`, presses Sign in, then Sign in with Google, chooses their account, and
   closes the window on the Google Skills home page, never on a lesson. Nobody types a password for them.
2. **Name the account.** The learner sets `PROGRESS_GOOGLE_ACCOUNT` to their address in their shell, never in a file in this repository.
3. **Fetch.** `pnpm progress:fetch` covers every exam whose `pack.json` names a learning path; `pnpm progress:fetch <exam>` covers one.
   It runs headless. Close the login window first: an open window holds the profile.
4. **Read the result.** Each run prints one line per exam with the number of activities and how many are done, and writes
   `<exam id>.json` in the progress folder (`PROGRESS_OUT_DIR`, default `star-exam-companion/progress` in the application-data folder):
   `{ "fetchedAt", "exam", "path", "account": "real", "activities": [ { "name", "kind", "percent", "done" } ] }`. The file holds no address.

## Stops

- The signed-in account is not `PROGRESS_GOOGLE_ACCOUNT`, or cannot be confirmed: the command stops with one line, opens no learning
  path page and writes nothing. Run step 1 again with the right account.
- Chrome already holds the profile: close the login window, or stop a fetch that is still running (a headless one has no window:
  `pkill -f progress-profile`), then run the command again.
- The grid and the list view disagree, or a card cannot be read: that exam stops with the reason and the others still run; the exit code is 1.
