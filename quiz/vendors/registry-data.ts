// The registry's data side: the vendors and what the pages say about them. It imports no reading or React code, so a page, a client
// component or a Node script can import it without pulling in a vendor's crawler. registry.ts and registry-ui.tsx add the rest.
import type { VendorBranding, VendorManifest } from "../lib/vendor.ts"
import { googleVendor } from "./google/vendor.ts"

export const vendors: readonly VendorManifest[] = [googleVendor]

// What a page says when the exam names no vendor: no affiliation, no brand, nothing taken from a vendor.
export const GENERIC_BRANDING: VendorBranding = {
  keyword: "",
  audience: "any exam",
  certifications: "exams",
  disclaimer: "",
  bannerDisclaimer: "",
  notOfficial: "",
  checkAgainst: "the official sources",
  officialDocs: "official sources",
  examGuide: "its sources",
  documentation: "its official sources",
  noPassingScore: "",
  learningSite: "the official course",
  readingSource: "the official course",
}

// The manifest of a vendor id, or undefined for an exam with no vendor or one that is not registered.
export function vendorOf(id: string | undefined): VendorManifest | undefined {
  return vendors.find((vendor) => vendor.id === id)
}

export function brandingFor(id: string | undefined): VendorBranding {
  return vendorOf(id)?.branding ?? GENERIC_BRANDING
}
