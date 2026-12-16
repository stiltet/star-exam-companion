import type { VendorManifest } from "./vendor.ts"

// The vendor guard (docs/architecture.md, section 2): a vendor's names and hosts, as its manifest lists them, appear nowhere in the
// repository except its own folder, the exams' content and docs/vendors.md. There is no exemption list (rule 22): a leak is moved
// behind the vendor, or made generic.

export type RepoFile = { path: string; text: string }
export type Leak = { vendor: string; file: string; line: number; found: string }

// Paths are relative to the repository root, with forward slashes.
export function mayNameVendor(vendor: Pick<VendorManifest, "id">, file: string): boolean {
  return file.startsWith(`quiz/vendors/${vendor.id}/`) || file.startsWith("exams/") || file === "docs/vendors.md"
}

export function findLeaks(vendors: readonly Pick<VendorManifest, "id" | "names" | "hosts">[], files: readonly RepoFile[]): Leak[] {
  const leaks: Leak[] = []
  for (const vendor of vendors) {
    const needles = [...vendor.names, ...vendor.hosts]
    for (const file of files) {
      if (mayNameVendor(vendor, file.path)) continue
      const lines = file.text.split("\n")
      lines.forEach((text, index) => {
        for (const needle of needles) {
          if (text.includes(needle)) leaks.push({ vendor: vendor.id, file: file.path, line: index + 1, found: needle })
        }
      })
    }
  }
  return leaks
}
