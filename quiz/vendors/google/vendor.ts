import type { VendorManifest } from "../../lib/vendor.ts"

// Google: Google Cloud certifications and the courses of their learning paths on Google Skills. This app is not affiliated with Google.
export const googleVendor: VendorManifest = {
  id: "google",
  name: "Google",
  ports: ["reading", "progress", "branding"],
  names: ["GoogleCloudLogo"],
  hosts: ["skills.google", "cloudskillsboost.google", "googleapis.com"],
  brandGuidelines: "https://about.google/brand-resource-center/",
}
