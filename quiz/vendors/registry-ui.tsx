// The registry's React side: what the pages draw for a vendor. Kept apart from registry.ts because Node scripts and tests import
// the registry and cannot load .tsx. Like registry.ts, it is the only way the app reaches a vendor's components.
import type { ReactElement } from "react"
import { VendorMark as GoogleMark } from "./google/branding/mark.tsx"

// A Map, not an object: a vendor called "constructor" or "toString" is a valid id and must not find a property every object inherits.
// Each value draws the mark, so no component is made while a page renders.
const LOGOS = new Map<string, (placement: string | undefined) => ReactElement>([["google", (placement) => <GoogleMark placement={placement} />]])

// The mark of the vendor an exam names, or nothing for an exam with no vendor or a vendor with no mark.
export function VendorLogo({ vendor, placement }: { vendor: string | undefined; placement?: string }): ReactElement | null {
  const draw = vendor === undefined ? undefined : LOGOS.get(vendor)
  return draw ? draw(placement) : null
}
