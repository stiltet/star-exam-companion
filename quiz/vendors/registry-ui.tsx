// The registry's React side: what the pages draw for a vendor. Kept apart from registry.ts because Node scripts and tests import
// the registry and cannot load .tsx. Like registry.ts, it is the only way the app reaches a vendor's components.
export { GoogleCloudLogo } from "./google/branding/google-cloud-logo.tsx"
