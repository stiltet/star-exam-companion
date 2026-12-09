// Which Read Aloud pages are read, and when. Pure parts only: no browser, no file access, so every rule is a plain Node test.
import { readingProgress } from "./progress.ts"
import type { ScoreLine } from "./learn.ts"

// The pages of one course already read, from the exam's saved lines.
export function pagesRead(lines: ScoreLine[], course: string): Set<string> {
  return new Set(readingProgress(lines)[course]?.read ?? [])
}

// One saved answer for a page marked read at `now`, in the shape the quiz keeps every answer.
export function readAnswer(course: string, page: string, now: Date, id: string): { id: string; at: string; mode: "reading"; asked: string[]; missed: string[] } {
  return { id, at: now.toISOString(), mode: "reading", asked: [`${course}/${page}`], missed: [] }
}

// When a page was last saved as read: the latest saved line for it. `at` is missing on a line saved before lines carried their moment.
export function readAt(lines: ScoreLine[], place: string): { date: string; at?: string } | null {
  let latest: { date: string; at?: string } | null = null
  for (const line of lines) {
    if (line.mode !== "reading" || !line.asked.includes(place)) continue
    const key = line.at ?? line.date
    if (latest === null || key > (latest.at ?? latest.date)) latest = { date: line.date, ...(line.at === undefined ? {} : { at: line.at }) }
  }
  return latest
}

const dayOf = (moment: Date, timeZone?: string): string => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(moment)

// "READ TODAY AT 14:05", "READ YESTERDAY AT 22:21", "READ 2 DEC AT 22:21" (the year too when it is not this year), in the given time zone
// (the device's own by default). A line with no moment says the day only: "READ 2 DEC".
export function readLabel(read: { date: string; at?: string }, now: Date, timeZone?: string): string {
  const moment = read.at === undefined ? null : new Date(read.at)
  if (moment === null || Number.isNaN(moment.getTime())) {
    const day = new Date(`${read.date}T12:00:00Z`)
    return `READ ${new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(day).toUpperCase()}`
  }
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(moment)
  const day = dayOf(moment, timeZone)
  const today = dayOf(now, timeZone)
  // Calendar days, so a day of 23 or 25 hours (the clocks changing) is still one day back.
  const yesterday = new Date(new Date(`${today}T12:00:00Z`).getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  if (day === today) return `READ TODAY AT ${time}`
  if (day === yesterday) return `READ YESTERDAY AT ${time}`
  const sameYear = day.slice(0, 4) === today.slice(0, 4)
  const date = new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) }).format(moment)
  return `READ ${date.toUpperCase()} AT ${time}`
}

