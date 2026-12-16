// True only in the build published on GitHub Pages (scripts/build-pages.sh sets it). That build is
// plain static files with no server behind it, so every place that would call the server checks
// this first and does nothing. The local app never sets it, so it behaves exactly as before.
// The literal process.env name is needed: Next replaces it with the value when it builds.
export const STATIC_DEMO = process.env.NEXT_PUBLIC_QUIZ_STATIC === "1"

// What the app calls itself in the tab, the installed app and the header. The demo says DEMO first,
// so nobody takes it for the real app. A build made with NEXT_PUBLIC_QUIZ_TITLE_PREFIX set (for a build under test, say
// "NEW - ") says that first instead, so it is told apart from the app in use; the demo's own word wins.
export function appNames(demo: boolean, label = ""): { name: string; short: string } {
  const prefix = demo ? "DEMO - " : label
  return { name: `${prefix}Star Exam Companion`, short: `${prefix}Star Exam` }
}

// The literal process.env name is needed: Next replaces it with the value when it builds.
const TITLE_PREFIX = process.env.NEXT_PUBLIC_QUIZ_TITLE_PREFIX ?? ""

export const APP_NAME = appNames(STATIC_DEMO, TITLE_PREFIX).name
export const APP_SHORT_NAME = appNames(STATIC_DEMO, TITLE_PREFIX).short

// Where the demo's setup instructions live.
export const SETUP_URL = "https://github.com/stiltet/star-exam-companion#full-local-setup"

// Where Google's rights, its trademarks and the sources of the glossary are stated, in full.
export const NOTICE_URL = "https://github.com/stiltet/star-exam-companion/blob/main/NOTICE"

// The sub-path the demo is served from, empty everywhere else. Next does not add it to a link or an
// icon path itself, so a server component that writes one reads it here.
export const BASE_PATH = process.env.QUIZ_BASE_PATH ?? ""

// The exams the demo was built for, so a reader can move between them: the site is plain files, so each
// exam is its own build, the default one at the root and every other at <root>/<exam id>/.
// scripts/build-pages.sh sets these; elsewhere they are empty.
export type DemoExam = { id: string; title: string; href: string; current: boolean }

// The titles are percent-encoded by quiz/lib/demo-list.ts, so that a semicolon or an equals sign in one cannot split the list.
function decodeTitle(encoded: string): string {
  try {
    return decodeURIComponent(encoded)
  } catch {
    // Not encoded (a list written by hand): the text is the title as it stands.
    return encoded
  }
}

export function demoExams(exams: string, root: string, fallback: string, current: string): DemoExam[] {
  return exams.split(";").filter(Boolean).map((entry) => {
    const [id = "", ...title] = entry.split("=")
    return { id, title: decodeTitle(title.join("=")) || id, href: id === fallback ? `${root}/` : `${root}/${id}/`, current: id === current }
  })
}

export const DEMO_EXAMS: DemoExam[] = demoExams(
  process.env.NEXT_PUBLIC_DEMO_EXAMS ?? "",
  process.env.NEXT_PUBLIC_DEMO_ROOT ?? "",
  process.env.NEXT_PUBLIC_DEMO_DEFAULT ?? "",
  process.env.NEXT_PUBLIC_DEMO_CURRENT ?? "",
)
