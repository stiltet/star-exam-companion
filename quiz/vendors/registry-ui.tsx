// The registry's React side: what the pages draw for a vendor. Kept apart from registry.ts because Node scripts and tests import
// the registry and cannot load .tsx. Like registry.ts, it is the only way the app reaches a vendor's components.
import type { ReactElement } from "react"
import { GoogleCloudLogo } from "./google/branding/google-cloud-logo.tsx"

const LOGOS: Record<string, (props: { placement?: string }) => ReactElement> = { google: GoogleCloudLogo }

// The mark of the vendor an exam names, or nothing for an exam with no vendor or a vendor with no mark.
export function VendorLogo({ vendor, placement }: { vendor: string | undefined; placement?: string }): ReactElement | null {
  const Logo = vendor === undefined ? undefined : LOGOS[vendor]
  return Logo ? <Logo placement={placement} /> : null
}
