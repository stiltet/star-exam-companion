// Where a private lesson's knowledge check is done: on the lesson's own page on Google Skills when the crawl manifest saved its address.
// Without one only the course page can be linked, and then the button uses its own wording for that ("open the course ... to do the
// review") instead of claiming to open the check.
export type KnowledgeCheckLink = { url: string; direct: boolean; label?: string }

export function knowledgeCheckLink(coursePath: string, lessonHref: string | undefined, courseUrl: string): KnowledgeCheckLink {
  if (lessonHref) return { url: `${coursePath}${lessonHref}`, direct: true, label: "DO THE KNOWLEDGE CHECK" }
  return { url: courseUrl, direct: false }
}
