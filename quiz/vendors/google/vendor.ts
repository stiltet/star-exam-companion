import type { VendorManifest } from "../../lib/vendor.ts"

// Google: Google Cloud certifications and the courses of their learning paths on Google Skills. This app is not affiliated with Google.
export const googleVendor: VendorManifest = {
  id: "google",
  name: "Google",
  ports: ["reading", "progress", "branding"],
  names: ["GoogleCloudLogo"],
  hosts: ["skills.google", "cloudskillsboost.google", "googleapis.com"],
  brandGuidelines: "https://about.google/brand-resource-center/",
  branding: {
    keyword: "Google Cloud",
    audience: "Google Cloud certification exams",
    certifications: "Google Cloud certifications",
    disclaimer: "Not affiliated with, sponsored or endorsed by Google. The Google Cloud name and logo are trademarks of Google LLC.",
    bannerDisclaimer: "Not affiliated with Google",
    notOfficial: "Not an official Google product.",
    checkAgainst: "Google's documentation",
    officialDocs: "official Google docs",
    examGuide: "Google's exam guide",
    documentation: "official Google Cloud documentation",
    noPassingScore: "Google does not publish a passing score.",
    learningSite: "Google Skills",
    readingSource: "Google",
  },
}
