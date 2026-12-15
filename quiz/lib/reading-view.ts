// A course and its source locations, as the active exam lists them.
export type Course = {
  id: string
  template: string
  title: string
  examId: string
  provider: "google" | "private"
  folder?: string
  format?: "rise"
  bundleBase: string
  path: string
}

export type PageSummary = { id: string; title: string }

export type Paragraph = { text: string; heading: boolean; lead?: string; bullet?: true }

export type Reading = { title: string; paragraphs: Paragraph[]; review: boolean; reviewAt: number[]; videoAt: number[] }

// Where the review button sits and the voice stops: before the paragraph the review stood before
// on Google. A review at the very start or end keeps the button at the end, with no stop.
export function reviewStop(review: boolean, reviewAt: number | null, count: number): number | null {
  return review && reviewAt !== null && reviewAt > 0 && reviewAt < count ? reviewAt : null
}

// The words on the button that sends the reader to a review done on the vendor's own site, where it is ticked off. source names that
// site's owner ("Google"). A button the vendor labelled itself keeps its label. direct is false when only the course page could be linked.
export function reviewButtonLabel(review: { direct: boolean; label?: string }, source: string): string {
  return review.label ?? (review.direct ? `DO THE REVIEW ON ${source.toUpperCase()}` : `OPEN THE COURSE ON ${source.toUpperCase()} TO DO THE REVIEW`)
}

// What a reading that is only a review says in place of text.
export function reviewOnlyNote(source: string): string {
  return `This reading is a review. Do it on ${source}, where it is ticked off.`
}