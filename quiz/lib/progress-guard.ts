// The progress commands' read-only rule, as one pure function so a test can pin it. Google counts an opened lesson as completed, so the
// browser may open only the account page and the pages it was told to: the learning path page and that path's course pages. A tab or popup (top level) is refused anything
// else. A frame inside a page may load other hosts (the page's own widgets), but never another page of the site itself, so an embedded
// lesson is refused too. A request that is not a navigation (a script's own background request) is not decided here: it is the site's.
export function isRefusedNavigation(input: { url: string; topLevel: boolean; siteHost: string; allowedPaths: readonly string[] }): boolean {
  let url: URL
  try {
    url = new URL(input.url)
  } catch {
    // An address that cannot be read is never opened.
    return true
  }
  const onSite = url.host === input.siteHost
  const allowedPage = url.pathname === "/users/edit" || input.allowedPaths.includes(url.pathname)
  return input.topLevel ? !(url.protocol === "about:" || (onSite && allowedPage)) : onSite && !allowedPage
}
