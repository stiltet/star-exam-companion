<div align="center">

<img src="quiz/public/favicon.png" width="112" alt="Star Exam Companion icon" />

# Star Exam Companion

**An accessible, open-source, voice-first study app for everyone and anything**

[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)
[![Node.js 22.18+](https://img.shields.io/badge/node-%E2%89%A522.18-339933.svg)](https://nodejs.org)
[![Next.js 16](https://img.shields.io/badge/Next.js-16-000000.svg)](https://nextjs.org)
[![Issues](https://img.shields.io/github/issues/stiltet/star-exam-companion.svg)](https://github.com/stiltet/star-exam-companion/issues)

**[▶ Watch the product demo](https://youtu.be/R-RCiKXjGpc)** (video, YouTube)

<a href="https://youtu.be/R-RCiKXjGpc"><img src="https://i.ytimg.com/vi/R-RCiKXjGpc/hqdefault.jpg" width="480" alt="Watch the Star Exam Companion product demo on YouTube" /></a>

</div>

> [!IMPORTANT]
> **Not an official Google product.** Star Exam Companion is independent and is not affiliated with,
> sponsored or endorsed by Google. The Google Cloud name and logo and the other Google product names
> are trademarks of Google LLC. Always check the content against Google's official documentation.

> [!NOTE]
> **Vibe-coded.** Most of this app was written by AI coding agents, steered by its owner in
> plain language rather than typed by hand. It has tests and an automated review gate, but read the code
> before you trust it with anything that matters.

**[Try the online demo](https://stiltet.github.io/star-exam-companion/)**: Study, Practice, the
Test exam, Flashcards and the Glossary run in your browser. Voice Quiz, Read Aloud and Progress
are core features that need the quiz on your own computer; every exam has its own copy of the demo, linked from the bar under the header; the [full local setup](#full-local-setup)
below gets everything working.

## Contents

- [Why Star Exam Companion](#why-star-exam-companion)
- [Accessible and neuro-friendly](#accessible-and-neuro-friendly)
- [Features](#features)
- [How it works](#how-it-works)
- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Choose your exam](#choose-your-exam)
- [Configuration](#configuration)
- [Full local setup](#full-local-setup)
- [Data and privacy](#data-and-privacy)
- [Project structure](#project-structure)
- [Development](#development)
- [Contributing and support](#contributing-and-support)
- [Credits](#credits)
- [Licence and trademarks](#licence-and-trademarks)

## Why Star Exam Companion

It started as a way to pass the Google Cloud Generative AI Leader exam, and its author passed it on the first try. It now serves
any Google Cloud exam, starting with that one, Professional Agentic Architect and Professional Cloud Architect. It turns an exam
guide into spoken scenes you answer out loud or with a tap, keeps asking what you have not learned
yet, and explains every wrong answer with the constraint that decides it. It runs on your own
machine, keeps your answers there, and works on a phone without a connection once installed.

## Accessible and neuro-friendly

The app is built to be accessible and neuro-friendly, so that anyone can study with it:

- **Voice first.** You can listen and answer by tapping, without reading long text. Read Aloud reads lessons sentence by
  sentence, with a night-reading mode.
- **One thing at a time.** Practice shows one question at a time, in a plain, minimal interface.
- **Checked for accessibility.** The browser tests scan the main pages with axe for WCAG 2.1 level A and AA violations in Chromium at
  375 px, the lowest phone width.
- **Honest about the limits.** A scan finds only what a machine can see. It does not cover keyboard or screen-reader use,
  the course lesson pages, or most study topics, so those still need checking by hand. If something blocks you, [report an issue](https://github.com/stiltet/star-exam-companion/issues).

## Features

| Feature | What it does | Requires |
|---|---|---|
| **Voice Quiz** | Reads each exam-style scene and its four options aloud, explains a wrong answer and its binding constraint, and keeps asking until each term is learned. | The local server, on macOS |
| **Read Aloud** | Reads public Google learning-path text and private copies saved on this server, sentence by sentence, with a night-reading mode. Previous and Next lesson, and Previous and Next course, sit at the top and bottom of each page. Private copies stay outside the repository and build. | The local server, on macOS |
| **Practice** | Exam-style questions by section or topic, with explanations and an "unanswered only" filter. | The local server, to save answers |
| **Test exam** | A timed exam that mirrors the real one, with a full review afterwards. | The local server, to save answers |
| **Flashcards and Glossary** | Every exam term, using the exam guide's own name first, each meaning with its source. | Nothing extra |
| **Progress** | Results per mode and per section, from every device that studies against your machine. | The local server |
| **Offline / connection status** | Tap the laptop icon in the header: answers waiting to send (Send now), where the questions came from (Update now), and whether the connection is secure and offline mode is ready (it needs https://). A dropdown on a phone, a dialog on a wide screen. The online demo shows fixed values. | The local server |
| **Offline** | The installed app opens every page with no connection; answers wait on the device and sync later. | The production build; HTTPS on other devices ([how](#full-local-setup)) |
| **Install tip** | On a phone or tablet, a small card offers to add the quiz to the home screen: an Install button on Android (or the browser-menu steps when the browser offers no prompt), the Share steps on iOS Safari. Desktop, in-app browsers and the installed app see nothing; non-Safari iOS browsers are told to open the page in Safari. The exam and Voice Quiz also suppress it. *Not now* hides it for 30 days. The online demo shows it too. | Nothing extra |

## How it works

- A **Next.js** app in `quiz/` renders every page and serves a few local API routes.
- Everything about one exam lives in its folder, `exams/<id>/`. Questions are
  built from the exam's glossary, scenes and section weights, read at run time. One install serves
  one exam: set `QUIZ_EXAM` to its exam name. Adding an exam is adding a folder; see
  [`docs/exams.md`](docs/exams.md). An exam folder in the old format 1 is refused until `pnpm exam:migrate [exam]` upgrades it where it stands. The upgrade is one way: the format 1 files are removed once the new ones are written, so they come back only from git. The sources of an upgraded exam carry a licence only when `pnpm exam:migrate <exam> ... --licence="<text>"` gives one (the licence comes last, and it always names the exams), and a public exam needs one on every source, so without it the exam stays unfinished until each source in its `sources.json` has a licence, or the exam is kept private with `pnpm exam:move <exam> --private`. An exam can also be **private**: kept in `$QUIZ_PRIVATE_DIR/exams/<id>/`, outside the repository, never committed or put in the online demo; `pnpm exam:move <exam> --private|--public` moves one between the two. `pnpm exam:import <deck.csv|deck.md> --id <id> --title <title> --source-title <t> --source-url <https> --licence <licence>` makes a private exam from a CSV or Markdown deck, `pnpm exam:new` makes an empty one, and `pnpm exam:check [exam]` names every problem an exam has.
- Read Aloud parses official course HTML on the server and sends plain text to the device; its HTML parser is not shipped to browsers.
- Answers are saved **on the device first** and then sent to the server, which appends them to
  `quiz/scores-<exam>.jsonl` on your machine. Your answers are sent nowhere else.
- Speech comes from the **macOS text-to-speech voice** (`say`), rendered on your machine and cached.
- A **service worker** stores the pages, so the installed app works offline.
- The installed app **reopens the last page you were on, at the place you had scrolled to**, if you left it less than 24 hours ago, in the same exam (otherwise it opens Home); the place, including a view named by the page's hash such as an exam under review, is kept on the device only, and a page the device does not hold is not opened offline; a loading screen covers the page until it is fully drawn.

## Requirements

| Requirement | Version | Notes |
|---|---|---|
| Node.js | 22.18 or newer | The first release that runs TypeScript without a flag; the tests need it. `.nvmrc` pins 24.22.2, the version CI runs, so with nvm run `nvm install` then `nvm use` in the repository. |
| pnpm | 10.6 or newer | Applies the dependency security pins in `pnpm-workspace.yaml`. |
| macOS | any current | Only for Voice Quiz and Read Aloud audio; everything else runs on Linux and Windows. |

## Quick start

Run the commands from a POSIX shell: Terminal on macOS and Linux, Git Bash or WSL on Windows.

```bash
git clone https://github.com/stiltet/star-exam-companion.git
```

```bash
cd star-exam-companion
```

```bash
pnpm install
```

```bash
pnpm build
```

```bash
pnpm start:local
```

Open **http://localhost:3000/**. This production build also works offline once installed.

For development, this server reloads as you change code but has no offline mode:

```bash
pnpm dev:local
```

`-H 127.0.0.1` keeps the quiz on your machine; the package's own `dev` and `start` scripts listen
on every network interface.

## Choose your exam

One install studies one exam. The exam is a folder under [`exams/`](exams/), and
you pick it with `QUIZ_EXAM` when you build and start the quiz. Without it you get the default,
`generative-ai-leader`.

| `QUIZ_EXAM` | Exam |
|---|---|
| `generative-ai-leader` (default) | Google Cloud Generative AI Leader |
| `agentic-architect` | Google Cloud Professional Agentic Architect. Read Aloud computes how many of the 8 courses of Google's learning path (learning path 4525, in Google's order) this server can read from its private store; it says **Unfinished** while any are unreadable. Every course is captured from Google Skills as you see it. |
| `professional-cloud-architect` | Google Cloud Professional Cloud Architect. Its glossary, voice scenes, study topics and practice questions are written from Google's own documentation, and the exam guide's six sections carry their weights. Read Aloud counts the 17 courses of Google's learning path (learning path 12, in Google's order) and says **Unfinished** until the ones with reading text are captured from your own Google Skills account; six courses are labs, videos and quizzes and have no text to read. |

### Private course readings

For all eight Agentic Architect courses (and any private course of any exam), one command saves every
lesson with no AI and no cost:

```bash
pnpm reading:crawl
```

With no argument it covers every exam on the server; `pnpm reading:crawl <exam>` limits it to one.
Before it reads a lesson it opens every expandable and selects each tab in turn, so the text it saves holds all of them (each tab's title just before its own text), and it puts `- LINK -` right after the words of every link, in the same sentence, which Read Aloud says as the word Link with a pause before and after. A web address is never shown or read out: it becomes `- LINK -`, or `- LINKS -` for several in a row. A lesson's knowledge check is left out of the reading and replaced by a Do the knowledge check button that opens the lesson on Google Skills. "(opens in a new tab)" is never read.
It starts a separate headless Chrome for Testing of its own (the one the browser tests already use, on its own
profile folder, apart from your everyday Chrome), signs in by pressing the browser's **Continue as** button for your saved Google
account when Google Skills offers it, or else the site's **Sign in** and **Sign in with Google** buttons, and closes it when it ends. A lesson delivered as a PDF is read too: the command fetches it in memory and extracts its text. The first time only, sign in to Google Skills once in a
visible window of that browser; [`skills/capture-reading/SKILL.md`](skills/capture-reading/SKILL.md) has the command.
It lists each course's lessons, reads every one on
every run, saves the missing ones and any whose text changed to the private store, pauses a random 2 to 15 seconds between pages, shows live
progress, and ends with one verdict per course: complete and current, complete but Google changed (what), or
incomplete (what). A video lesson is listed in its place and saved by its title only: the command never opens a video page (that would play it and mark it
watched) and keeps no transcript, and Read Aloud gives it a **Watch the video** button that opens it on Google Skills. It keeps a manifest per course, with lesson titles, addresses and hashes but never text, beside
the saved readings, so the next run reports lessons added, removed or reordered and any address or text that
changed. `pnpm reading:list <exam>` prints which lessons are saved against that manifest. At the end of a run that was not stopped, the crawl removes, for good, the saved copy of any lesson Google no longer lists in every course that finished with a complete list and no card left unread (`pnpm reading:prune [<exam>] --dry-run` lists them first; copy the private folder to keep them). A course with a card the crawl could not read keeps every saved lesson, and its report line says so on every run. Read Aloud's
**Unfinished** note says how to finish, and [`skills/capture-reading/SKILL.md`](skills/capture-reading/SKILL.md)
has the steps, including the exact Chrome start command, for a person or for any AI tool that can run commands.
**Use a secondary Google account for the capture, not the one you study with.** Google Skills counts a lesson as completed when
it is opened, and the crawl opens every lesson on every run, so the signed-in account's progress on the courses and the whole
learning path shows as complete (for example 66% of a certification path) although nothing was studied. The crawl prints
`Signed in as <address>` so you can see which account it uses.
Every run of `reading:crawl` and `reading:path` writes a log file, one line per event, to a `logs` folder beside the private store
(outside the repository); the command prints `Log: <path>`. It names the browser started, the sign-in route taken, each course and lesson with its
outcome, length and time, and every retry or failure with its error. It holds no lesson text, and addresses carry no ids. Add `--debug` (or set
`READING_DEBUG=1`) for the addresses visited, the frame found and the reads while a page settles. Send that file when a run goes wrong: it names the
signed-in account only by its first letter and domain (still personal data, so treat a log with care; logs from runs made before that change hold the full address: delete them before sharing one).
`READING_GOOGLE_ACCOUNT` names the one Google account the crawl may use, and it stops before opening a lesson, printing "Could not confirm that the signed-in
account is the one you asked for", when another account is signed in, when the settings page shows more than one address, or when none shows. The other `READING_*` settings (`READING_SITE`, `READING_CDP_URL`, `READING_FRAME_HOSTS`,
`READING_PROFILE_DIR`, `READING_SKIP_SIGNIN` and the `READING_*_MS` timings) exist so the tests can point the command at a fake lesson site. Leave them
unset: `READING_SITE` and `READING_FRAME_HOSTS` decide which hosts the signed-in session is sent to.

**Reading your own progress (read-only).** `pnpm progress:fetch` reads the percent bar and done tick of every course and lab on the Google
Skills learning path of every exam on the server, then opens each course's own page and reads every unit and the quiz in it (the `certification.learningPath` address in each exam's `exam.json`), and writes one private JSON file
per exam outside the repository, `<exam id>.json` in `PROGRESS_OUT_DIR` (default `star-exam-companion/progress` in your application-data
folder): `{ "fetchedAt", "exam", "path", "account": "real", "activities": [ { "name", "kind": "course" | "lab", "percent", "done", "units": [ { "name", "kind", "done", "score" (a completed quiz only) } ] } ] }`.
`pnpm progress:fetch <exam>` limits it to one exam; an exam whose `exam.json` names no learning path is skipped and named. It uses no AI
prints the signed-in address in the console and never writes it to a file. It has a Chrome for Testing profile of its own, `progress-profile` (`PROGRESS_PROFILE_DIR`), and its
own debugging port, 9333 (`PROGRESS_CDP_PORT`), so it never shares a browser or an account with `reading:crawl`, which uses the
secondary account above. It always starts its own headless Chrome and never attaches to a running one.

1. Once, run `pnpm progress:login` (it opens a window): press Sign in, then Sign in with Google, choose your real account, and close the
   window on the Google Skills home page, never on a lesson.
2. Make sure the `progress:login` window is closed: an open window holds the profile.
3. Run `pnpm progress:fetch` for every exam, or `pnpm progress:fetch <exam>` for one. It takes at most one exam and no options.

What it does, and what it never does:

- It opens the account page, to confirm who is signed in, each exam's path page, and the course page of each course on that path. The
  course page's address is read from the path page's own structured data, never from a card's link (a started course's card links into a
  lesson). A course page lists every unit and the quiz with a done tick, which is what is read; a completed quiz's score is only on
  its quiz page, so exactly the completed quizzes' pages are opened too, and a score is read from each. When no signed-in account can be confirmed, it stops with one line, opens no path page and writes nothing.
- It never opens a lesson or lab page, nor the page of a quiz that is not completed (Google counts an opened lesson as completed): any other page of the site is refused,
  in a tab, a popup or a frame. A frame may still load a page of another site (the path page's own widgets), and the path page's own
  background requests are the site's and are not filtered; the repo owner accepts that limit.
- It marks Read Aloud pages as read for you: a page that is only a video (its text is just its title) is saved as read, with the time of
  the run, when its unit on Google Skills is done. The course is matched by its Google Skills template id from the exam's courses list, the page by
  its title. A repeated title is paired by position (the second page of that name is the second unit of that name); when the name appears a different number of times as pages and as units, or the order of a private copy is not proven against Google's, those pages are left unmarked and said so on the console. A quiz or a lab is never the unit of a reading page.
  A page already read keeps its own time, a page with text is never marked, and nothing is ever unmarked (to undo a mark, remove its line from
  `scores-<exam id>.jsonl` by hand). To read each course's text the command also uses Google's public course files from this machine, with no
  cookie and no browser, and opens no page of your account for that; run it while the quiz is not saving answers. The page's button says
  when it was read (`✓ READ YESTERDAY AT 22:21`, in your device's time) and offers MARK AS READ only while it is unread.
- Before Chrome starts it deletes the profile's saved session (the list of tabs to restore), so "Continue where you left off" never
  reopens a lesson; your sign-in and settings are kept. Any page that still appears is closed unread.
- It reads the grid view and the list view and stops, for that exam, when they disagree. One exam failing does not stop the others, and
  the exit code is then 1. A file's `fetchedAt` is the last run that worked for that exam: a failed exam keeps its earlier file.
- An interrupted run kills the Chrome it started. A fetch killed outright (`kill -9`) can leave a headless Chrome holding the profile and the
  port; the next run then says so, and `pkill -f progress-profile` stops it.
- While it runs, Chrome listens for debugging on 127.0.0.1 (port 9333), so a program of yours on this machine could read the signed-in
  session until the run ends.

**What is saved, and deleting it.** The progress files (`<exam id>.json`, mode 600, in a folder only you can open) hold the course and lab
names, percentages and done ticks of your real account, and never your address. They are kept until you delete them: delete the
`progress` folder to remove them all. The `progress-profile` folder holds the signed-in Google session of your real account: delete it to
sign that account out of this browser (run `pnpm progress:login` to sign in again). Neither folder is ever in the repository.
`PROGRESS_OUT_DIR`, `PROGRESS_PROFILE_DIR` and `PROGRESS_CDP_PORT` change the three places; leave them unset, like the other settings in
this section. The commands share only the site address setting with the crawl (`READING_SITE`). A profile or progress folder inside a
repository checkout, also through a link, is refused. Only one `progress:fetch` runs at a time: a lock file next to the profile folder
holds the run, and a second fetch says so and stops (`progress:login` refuses while a Chrome holds the profile). If a fetch is killed
outright (`kill -9`) its headless Chrome keeps running and the next run refuses with the `pkill -f progress-profile` hint; stopping it
that way clears the way, and a lock left by a dead process is taken over. A learning path address in an exam's `exam.json` must be on the Skills site itself.

To add a new exam, use the `/add-exam <exam name>` skill ([`skills/add-exam/SKILL.md`](skills/add-exam/SKILL.md)). It lists the
exam's Google Skills learning path in Google's order with `pnpm reading:path <address>` (which prints the courses, or with
`--json` the whole `reading.json`), creates the exam, runs the crawl for it, and then writes the glossary, voice scenes, study
topics and practice questions from official Google sources, one stage at a time, each ending with `node --test`. Anything with no
official source is left out and named as unfinished, never invented.

Good to know about private readings:

- **Unfinished.** Read Aloud still says **Unfinished** while any of the 8 courses cannot be read here.
  Without your own captures the Agentic Architect exam reads 0 of 8, because every course is captured from
  Google Skills as you see it; capturing them all makes it 8 of 8 and the notice goes away.
- **Where the text lives.** Each capture is one file per page in a folder outside this repository:
  `QUIZ_PRIVATE_DIR` if you set it, otherwise `star-exam-companion/private-reading` in your operating
  system's application-data folder. A page may hold up to 1,000,000 characters and no more than 4 MB once saved
  (control characters and quotes take more room when saved, so such a page can be refused below the
  character limit), a heading up to 500 characters, and a course up to 300 pages or 200 MB; a full course refuses a new page, and replacing an existing page still works. The
  folder is never committed and is never part of a static build or the online demo.
- **Also on your devices.** The offline worker on each device that has the quiz installed keeps every
  captured page, opened or not, so it can be read offline. Private text is therefore on this server and
  on those devices.
- **What is saved.** The crawl saves each lesson's reading text, exactly as Google Skills shows it to the signed-in user, and
  nothing else. A lesson with no reading text saves nothing and is named in the report. Reading a lesson again replaces its copy.
- **Deleting it.** Delete a page's file, or the folder, to remove the server copies. Each file is named by a
  hash of its page id, so open a file to see its `title` and `savedAt` and find the page it holds. Clear this site's
  data on each device to remove its offline copies. Night reading's recording is built from the text and
  lives in `NIGHT_DIR`: it is replaced the next time Night reading builds (when the server starts, when
  the exam is switched, or when its page asks), so delete that folder to remove it at once. Each reading's spoken clip is kept
  in a `clips` folder inside `NIGHT_DIR`, uncompressed and so much larger than the recording, so a changed reading is the only one spoken again, and a changed Mac voice speaks every reading again the next time a reading has to be spoken. The voice is identified by speaking a short sentence, only when a clip must be spoken or none is remembered yet, and remembered in `NIGHT_DIR`; if that fails the build stops with a message and tries again later. A voice that is not repeatable, or one switched while a build is running, can leave two voices in one recording. Delete `clips` too to remove the clips. Deleting a
  copy does not remove the ticks you earned for it, which stay in your saved scores. The capture also keeps two things beside the store, outside the
  repository: its run logs (one small file per run in a `logs` folder next to `private-reading`, holding no lesson text and the signed-in
  account only as its first letter and domain; delete them whenever you like) and the capture browser's own profile folder, `cft-profile`, which
  holds the signed-in Google session of the capture account: delete it to sign that account out of the capture browser.
- **Demo build check.** Building the online demo stops if any source file holds a captured page's text. A
  capture is compared when its whole text is at least 40 characters long, and each of its lines that is at
  least 40 characters long is compared too. A capture whose whole text and every line are shorter than that,
  such as the single word "Continue", is not compared and cannot block the build. A line that is only part of a
  public name the exams already say (a course title, or a glossary term, which every scene's answer and options is) is not compared either.
- **If a copy is lost.** The store is not in the repository or its backups. Recover by capturing the page
  again from Google Skills while signed in.
- **Offline voice.** When the Mac cannot be reached, Read Aloud uses an English voice installed on the
  device itself and says so. It never falls back to a remote voice. A device with no local English voice
  shows a message instead of staying silent, and the rest of the quiz still works.

To see which exams your copy has:

```bash
ls exams
```

To switch exams while the quiz runs, open **Progress**, scroll to the bottom, pick the exam under
**Switch exam** and confirm. Every device on that computer follows the choice, and each exam keeps
its own scores, Night reading place and stored Night recording. The default exam keeps its older
Night recording too. The choice is saved in `quiz/active-exam.json`, which git ignores. A change to a different exam also
adds a line (time, the exam left, the exam chosen) to `quiz/exam-switches.log`, next to it and also ignored by git.
If the log cannot be written, the switch still succeeds and the server reports the error.
If a device cannot update its older offline worker after a switch, it says so and offers **Try loading again**;
it does not quietly reopen the previous exam.

`QUIZ_EXAM` sets the exam a fresh install starts with, before anything is chosen. Set it for the
build and for the start. Replace `EXAM` with a name from the list:

```bash
QUIZ_EXAM=EXAM pnpm build
```

```bash
QUIZ_EXAM=EXAM pnpm start:local
```

For development, `QUIZ_EXAM=EXAM pnpm dev:local`
serves the same exam. If you run the quiz as a login service ([full local setup](#full-local-setup)),
put `QUIZ_EXAM=EXAM` in `quiz/.env.local`, then build and restart. Your answers stay separate for
each exam, so switching never mixes them.

Missing your exam? An exam is a folder of data, with no code to change: see
[`docs/exams.md`](docs/exams.md) and [Contributing and support](#contributing-and-support).

## Configuration

All settings are optional environment variables. Put them in `quiz/.env.local` (git ignores it) or
in the shell that starts the quiz.

| Variable | Default | Purpose |
|---|---|---|
| `QUIZ_LAN_HOST` | unset | The host name, without a port, that other devices open. Prefer the machine's local name, such as `quiz-mac.local`, over an address. Unset, only pages opened on this machine (`localhost`, `127.0.0.1`, `[::1]`) can save answers. |
| `QUIZ_EXAM` | `generative-ai-leader` | The exam to serve: a folder name under `exams/`. Only the starting exam: once you switch on the Progress page, that choice wins. |
| `QUIZ_EXAM_SETTING_FILE` | `quiz/active-exam.json` | Where the exam chosen on the Progress page is saved. |
| `QUIZ_SCORES_FILE` | `quiz/scores-<exam>.jsonl` | Where answers are saved. The default name carries the exam, such as `scores-generative-ai-leader.jsonl`. |
| `QUIZ_SCORES_DIR` | unset | A folder that keeps one `scores-<exam>.jsonl` per exam, for a test instance, so its answers never reach your real scores. `QUIZ_SCORES_FILE` wins when both are set. |
| `QUIZ_ROOT` | the parent of `quiz/` | Where `exams/` and the scores live, for a test instance that serves a scratch copy of the exams. |
| `QUIZ_PRIVATE_DIR` | the OS app-data folder's `star-exam-companion/private-reading` directory | Where private reading copies are stored, outside the repository and build. Must be an absolute path. |
| `NIGHT_DIR` | `~/Library/Caches/star-exam-night` | Where night-reading audio is cached. An absolute path starting with `/`; any other value is ignored and the default is used. |
| `QUIZ_NIGHT_PRELOAD` | on | The night-reading recording starts building when the server starts and when the exam is switched, so it is ready before the page is opened. `0` turns that off. The browser suite enables it with pre-seeded scratch recordings. Any other test instance must set it to `0` or point `NIGHT_DIR` at a scratch folder, or its start builds a recording into the real cache. |
| `QUIZ_DIST_DIR` | `.next` | The build folder, so a second build does not replace a running one. |

## Full local setup

This sets the quiz up the way its author runs it, with every feature working: at `http://localhost/`,
and over HTTPS on your phone, offline, with the voice. It takes about 20 minutes.

**You need** everything under [Requirements](#requirements), plus [nginx](https://nginx.org) and
`openssl`. The voice needs a Mac. `quiz-mac.local` below stands for the machine's local host
name. Prefer that name over an address: the certificate keeps matching when the address changes.

**1. Clone, install and build.** Run the clone, install and build commands of
[Quick start](#quick-start), but not its start command.

**2. Tell the quiz its host name.** On macOS, `scutil --get LocalHostName` prints it; add `.local`.
On Linux, `hostname` prints it; add `.local` when an mDNS responder such as Avahi publishes it, and otherwise use the machine's address. On Windows, use the computer name when the other
device can resolve it. An address is only for a device that cannot resolve the name. Then, with
the name replaced, add it to `quiz/.env.local` (the `>>` keeps any settings already there):

```bash
echo "QUIZ_LAN_HOST=quiz-mac.local" >> quiz/.env.local
```

**3. Make the certificate** that lets your phone use HTTPS. It is yours alone: the root key that
could sign other certificates is deleted as soon as it is made. Keep `certs/quiz.key` private, and
never commit or share it; it is the one secret.

```bash
bash scripts/make-cert.sh certs quiz-mac.local
```

**4. Keep the quiz running** on port 47830, and start it again at login. Build first (step 1): the
service starts the built app.

On **macOS**, run this from the repository folder, then load it:

```bash
REPO="$(pwd)"
mkdir -p ~/Library/LaunchAgents
cat > ~/Library/LaunchAgents/com.star-exam-companion.plist <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.star-exam-companion</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/zsh</string>
    <string>-lc</string>
    <string>cd "$REPO" &amp;&amp; exec pnpm start:local -p 47830</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/star-exam-companion.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/star-exam-companion.log</string>
</dict>
</plist>
EOF
```

```bash
launchctl bootstrap gui/$UID ~/Library/LaunchAgents/com.star-exam-companion.plist
```

On **Linux**, create the folder and save the file below as
`~/.config/systemd/user/star-exam-companion.service`. Replace `/path/to/star-exam-companion`,
`/path/to/node/bin` (`dirname "$(command -v node)"` prints it) and `/path/to/pnpm`
(`command -v pnpm` prints it); a systemd service does not see the `PATH` of your shell.

```bash
mkdir -p ~/.config/systemd/user
```

```ini
[Unit]
Description=Star Exam Companion

[Service]
WorkingDirectory=/path/to/star-exam-companion
Environment=NEXT_TELEMETRY_DISABLED=1
Environment=PATH=/path/to/node/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=/path/to/pnpm start:local -p 47830
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```

```bash
systemctl --user daemon-reload && systemctl --user enable --now star-exam-companion
```

```bash
loginctl enable-linger "$USER"
```

The last command keeps the service running when you are logged out.

**Windows** has no ready-made service here. Start the quiz by hand from Git Bash when you want it:
`pnpm start:local -p 47830`. The certificate
and nginx steps work on Windows as [`docs/https.md`](docs/https.md) describes.

**5. Put nginx in front, on ports 80 and 443.** Install nginx first if you do not have it; the
commands for each system are in [`docs/https.md`](docs/https.md#4-serve-it-over-https). Save this as
`star-exam-companion.conf` with the full path to your `certs/` folder in both certificate lines. [`docs/https.md`](docs/https.md#4-serve-it-over-https)
says where it goes on macOS, Linux and Windows, and how to load it.

```nginx
server {
    listen              80 default_server;
    server_name         _;

    location / {
        # This machine and private network ranges only. Anything allowed here can save and
        # reset answers, so narrow it to your own network's range if you can.
        allow 127.0.0.1;
        allow 10.0.0.0/8;
        allow 172.16.0.0/12;
        allow 192.168.0.0/16;
        deny  all;
        proxy_pass         http://127.0.0.1:47830;
        proxy_http_version 1.1;
        proxy_set_header   Host              $http_host;
        proxy_set_header   X-Forwarded-Proto $scheme;
        proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_read_timeout 60s;
    }
}

server {
    listen              443 ssl default_server;
    server_name         _;
    ssl_certificate     /full/path/to/certs/quiz.crt;
    ssl_certificate_key /full/path/to/certs/quiz.key;
    ssl_protocols       TLSv1.2 TLSv1.3;

    location / {
        allow 127.0.0.1;
        allow 10.0.0.0/8;
        allow 172.16.0.0/12;
        allow 192.168.0.0/16;
        deny  all;
        proxy_pass         http://127.0.0.1:47830;
        proxy_http_version 1.1;
        proxy_set_header   Host              $http_host;
        proxy_set_header   X-Forwarded-Proto $scheme;
        proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_read_timeout 60s;
    }
}
```

If nginx already has a default site on port 80, as Debian and Ubuntu do, remove it or drop
`default_server` from the first block. Allow ports 80 and 443 through the machine's firewall.

**6. Trust the certificate on each device.** Install `certs/quiz-ca.crt`: step-by-step instructions
for **iOS, Android, macOS, Windows and Linux** are in
[`docs/https.md`](docs/https.md#5-trust-the-certificate-on-each-device).

**7. Check it.** Open `https://quiz-mac.local/` on your phone, using the name from step 2. It loads
with no warning. Add it to the home screen, tap the laptop icon in the header, and check that
**Secure / Offline** says *Yes / Ready*. The same name works over plain HTTP at
`http://quiz-mac.local/`, without offline mode.

**Update, restart, stop and remove.** The running server keeps serving the build it started with,
and building underneath it can break pages, so to update: stop it, `git pull`, install, build,
start.

| | macOS | Linux |
|---|---|---|
| Restart | `launchctl kickstart -k gui/$UID/com.star-exam-companion` | `systemctl --user restart star-exam-companion` |
| Log | `tail -f ~/Library/Logs/star-exam-companion.log` | `journalctl --user -u star-exam-companion -f` |
| Stop and remove | `launchctl bootout gui/$UID/com.star-exam-companion`, then delete the plist | `systemctl --user disable --now star-exam-companion`, then delete the unit file |

To go back to an earlier version, check it out with git, install, build and restart. Your answers in
`quiz/scores-<exam>.jsonl` are not touched by any of this; copy that file before you re-clone. An install that studied before exams were named had its scores file renamed on the first run of this version, so read [Running an exam](docs/exams.md#running-an-exam) before going back. The
certificate lasts 825 days; see [Renewing or removing it](docs/https.md#renewing-or-removing-it) in
the guide. A host name keeps working when the address changes. If a device cannot resolve the
name and the certificate had to use an address, repeat steps 2 and 3 and trust the new certificate
when that address changes.

## Data and privacy

- **Your answers stay on your machine**, in `quiz/scores-<exam>.jsonl` and in the browser of each device
  you study on. Git ignores the scores file and its backups.
- **No accounts, analytics or tracking.** The app's own scripts and the start and dev commands
  here switch Next.js telemetry off.
- **Private course copies** stay under `QUIZ_PRIVATE_DIR`, outside the repository. The Pages build
  refuses a store inside a Git checkout and checks that saved text is not present in its source trees; its
  static export contains neither reading pages nor a service worker.
- **Deleting your data:** **Reset progress** on the Progress page empties `quiz/scores-<exam>.jsonl`
  after copying it to `quiz/scores-backups/`. To erase everything, delete `quiz/scores-*.jsonl` and
  `quiz/scores-backups/`, then clear this site's data in each browser you studied in.
- **The online demo** is hosted by GitHub Pages, which, like any web host, sees visitors' IP
  addresses. The demo has no accounts, analytics or server of its own, and keeps your answers only
  in your browser's storage for the github.io site.
- **Read Aloud** fetches Google's course text live from Google's servers; whoever runs the quiz is
  responsible for following Google's terms for it. See [`NOTICE`](NOTICE).

## Project structure

```text
.
├── quiz/                 The Next.js app: pages, components, API routes and tests
├── pages-static/         The online demo's own files, laid out like quiz/
├── exams/                One folder per exam: glossary, scenes, sections, study questions
├── docs/https.md         HTTPS, certificates and offline mode on every platform
├── scripts/              make-cert.sh (HTTPS certificate), build-pages.sh (online demo)
├── .github/workflows/    Online demo (GitHub Pages) and CodeQL scanning
├── LICENSE               MIT, for this repository's own files
└── NOTICE                Third-party code, dependencies, trademarks and Google's material
```

## Development

```bash
node --test
```

```bash
pnpm build
```

`node --test` runs every unit test; `pnpm build` also type-checks the app. The tests of the crawl command are split into ten files (`quiz/vendors/google/reading/reading-crawl-run-*.test.ts`) that share their set-up in `quiz/vendors/google/reading/crawl-run-helpers.ts`, so they run at the same time.

Install the browser test engines once after installing dependencies:

```bash
pnpm e2e:install
```

Run the complete gate (unit tests, then the browser tests, which build and type-check the production app in their own folder, `quiz/.next-e2e`, so a running quiz is never built over) from the repository root:

```bash
pnpm gate
```

The same gate runs as two steps, for a runner that limits how long one command may take: `pnpm gate:unit`, then `pnpm gate:browser`. Both write a timing report under `temp/gate/`. No test may take more than 45 s and no test file more than 60 s, measured while the test files run together; a slow test is made faster, never listed as an exception.

Or run just the browser suite:

```bash
pnpm e2e
```

The browser suite builds a separate production instance in `quiz/.next-e2e`, starts it on
`http://localhost:47822`, and uses temporary scores, speech caches and night-reading storage. It never reuses
a running server or writes personal scores, even when `QUIZ_SCORES_FILE` is set in the shell or
`quiz/.env.local`. The tests run on two workers, each with a server of its own, so they share no state: the first server
builds the app, and the second starts from that build on the next port, 47823 (the suite sets
`QUIZ_E2E_BUILD_PORT` to tell it which port builds). If these ports are in use, set `QUIZ_E2E_PORT`
to another unused port (the second server uses the next one):

```bash
QUIZ_E2E_PORT=47824 pnpm e2e
```

The browser suite also scans the main pages, one study section and topic, and the open menu, the saving panel, an answered question, the voice
quiz and its offline state, with axe for WCAG 2.1 level A and AA violations at 375 px (`quiz/e2e/a11y.spec.ts`).
A scan finds only what a machine can see, so keyboard and screen-reader use are not covered and still need checking by hand.

Chromium runs the pages and WebKit (iPhone Safari's engine) runs the offline and installed-app Back tests, both at 375 px, the lowest phone width. The tests cover page rendering, voice answers,
practice filters, exam resume and submission, flashcards, glossary links, study navigation, reading navigation, progress,
reset, and offline pages with answer persistence and reconnection. Sound is disabled before page
scripts run; speech requests return silent test audio. Every exam's voice clips are pre-seeded in
the scratch cache, so service-worker downloads use the real speech API without generating speech
or reading the user's cached recordings. Reading pages use original synthetic
course text, not Google's live content. Night tests use the real status and audio routes with
pre-seeded, silent recordings, not generated speech. They check separate recordings and places
for both exams, including an older default-exam recording. Cross-device switching tests also check
that a queued answer stays with its original exam. Each test has fresh browser storage and scratch scores.
Failed tests leave screenshots and traces under `quiz/test-results/` (gitignored).

Both gate stages must pass before a change is proposed. This automates the smoke journeys
listed above, not every possible action or device behaviour: actual iPhone installation, sound output,
macOS voice generation, LAN certificates and Google's live course responses are not exercised.

The online demo is a static export of the same app, built once for every exam. `bash scripts/build-pages.sh` builds it into
`pages-out/` (the default exam at the root, every other exam under `pages-out/<exam id>/`); it works on a temporary copy in the git-ignored `.pages-work/` folder (linking in the dependencies this checkout has installed, or installing its own where there are none), so `quiz/` is never changed. It replaces Voice Quiz,
Read Aloud and Progress with a panel that says they need the local install, and filters Practice
in the browser. Before exporting, it refuses private reading data in exams and verifies that the
private store stays outside the repository. The workflow in `.github/workflows/pages.yml` publishes it on every push to `main`.
Once, in the repository settings, set **Pages > Source** to **GitHub Actions**.

## Contributing and support

- **Bugs and ideas:** open a [GitHub issue](https://github.com/stiltet/star-exam-companion/issues).
- **Changes:** fork the repository, keep each pull request to one change, and include tests.
- **A new exam:** it is a folder of data, with no code to change. Follow
  [Add an exam with a pull request](docs/exams.md#add-an-exam-with-a-pull-request), and
  read [`CONTRIBUTING.md`](CONTRIBUTING.md) first.
- **Content corrections:** every glossary entry names its source; point to the official page that
  shows the correct wording.
- **Security problems:** please do not open a public issue. Report them privately with GitHub's
  private vulnerability reporting: **Security** tab, then **Report a vulnerability**.

## Credits

- **[gail-exam-preparation](https://github.com/ludovicobesana/gail-exam-preparation)** by
  [Ludovico Besana](https://www.ludovicobesana.com/), MIT. Star Exam Companion is built on it.
- **[shadcn/ui](https://github.com/shadcn-ui/ui)** by shadcn, MIT, for the UI components in
  `quiz/components/ui/`.
- **Open-source libraries:** [Next.js](https://nextjs.org), [React](https://react.dev),
  [Radix UI](https://www.radix-ui.com), [Tailwind CSS](https://tailwindcss.com),
  [Lucide](https://lucide.dev) and the other packages in `quiz/package.json`, each under its own
  licence.
- **Google's** exam guide, study guide and documentation, cited row by row in the glossary.

## Licence and trademarks

This repository's own files are released under the [MIT licence](LICENSE). The parts of `quiz/` that
come from gail-exam-preparation keep their MIT notice in [`quiz/LICENSE`](quiz/LICENSE).
[`NOTICE`](NOTICE) lists everything the licence does not cover: third-party code, dependencies,
Google's trademarks and logo, Google's text, and the system voice.
