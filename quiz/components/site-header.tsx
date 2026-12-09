import { SiteHeaderView } from "@/components/site-header-view"
import { activeExam } from "@/lib/exam"
import { sitePages } from "@/lib/pages"

// The menu of the exam this install serves, read for each request.
export function SiteHeader() {
  const links = sitePages(activeExam().meta).map((page) => ({ href: page.href, label: page.menu }))
  return <SiteHeaderView links={links} />
}
