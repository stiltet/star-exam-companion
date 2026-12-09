// What every vendor module declares about itself (quiz/vendors/<id>/vendor.ts). The registry lists the manifests, and the registry
// test checks that each is complete and that the app reaches a vendor's code only through the registry.
export type VendorPort = "reading" | "progress" | "branding"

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
}
