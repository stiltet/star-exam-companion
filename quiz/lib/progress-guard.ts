// The progress commands' read-only rule, as one pure function so a test can pin it. Google counts an opened lesson as completed, so the
// browser may open only the account page and the one learning path page it was told to. A tab or popup (top level) is refused anything
// else. A frame inside a page may load other hosts (the page's own widgets), but never another page of the site itself, so an embedded
// lesson is refused too. A request that is not a navigation (a script's own background request) is not decided here: it is the site's.
export function isRefusedNavigation(input: { url: string; topLevel: boolean; siteHost: string; allowedPath: string }): boolean {
  let url: URL
  try {
    url = new URL(input.url)
  } catch {
    // An address that cannot be read is never opened.
    return true
  }
  const onSite = url.host === input.siteHost
  const allowedPage = url.pathname === "/users/edit" || (input.allowedPath !== "" && url.pathname === input.allowedPath)
  return input.topLevel ? !(url.protocol === "about:" || (onSite && allowedPage)) : onSite && !allowedPage
}
