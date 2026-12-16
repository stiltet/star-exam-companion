// What every vendor module declares about itself (quiz/vendors/<id>/vendor.ts). The registry lists the manifests, and the vendor
// guard test reads them: a name or host a manifest lists may appear only inside that vendor's folder, exams/ and docs/vendors.md.
export type VendorPort = "reading" | "progress" | "branding"

// The words the pages use about a vendor and its exams. A page reads these, so no page names a vendor.
export type VendorBranding = {
  // "Google Cloud": a search keyword, and the label beside a result.
  keyword: string
  // "Google Cloud certification exams": what the app is a study companion for.
  audience: string
  // "Google Cloud certifications": what the author prepares for.
  certifications: string
  // The footer's statement of affiliation and trademarks.
  disclaimer: string
  // The demo banner's short statement of affiliation, before its link.
  bannerDisclaimer: string
  // "Not an official Google product.", the About page's opening statement.
  notOfficial: string
  // What an answer is checked against, "Google's documentation".
  checkAgainst: string
  // "official Google docs": where study topics link to.
  officialDocs: string
  // "Google's exam guide": what the glossary is checked against.
  examGuide: string
  // "official Google Cloud documentation": where the glossary's terms come from.
  documentation: string
  // A plain fact about the exam's scoring that the Test exam shows.
  noPassingScore: string
  // "Google Skills": the site whose course a reading comes from, named on the buttons that open it.
  learningSite: string
  // "Google": who a reading's review and videos belong to, named where the app sends the reader there.
  readingSource: string
}

export type VendorManifest = {
  id: string
  // Shown wherever the app says whose course, logo or progress it is.
  name: string
  // Which parts of the app this vendor supplies.
  ports: readonly VendorPort[]
  // Identifiers that belong to this vendor, such as its logo component.
  names: readonly string[]
  // Hosts that belong to this vendor, matched as text.
  hosts: readonly string[]
  // The vendor's own page on how its name and logo may be used.
  brandGuidelines: string
  branding: VendorBranding
}
