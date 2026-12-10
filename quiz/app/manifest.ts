import type { MetadataRoute } from "next"
import { activeExam } from "@/lib/exam"
import { APP_NAME, APP_SHORT_NAME, BASE_PATH } from "@/lib/static-demo"
import { brandingFor } from "@/vendors/registry-data"

// The online demo's export needs this built as a file; the local app serves the same thing.
export const dynamic = "force-static"

// What Android needs to offer the install. start_url and scope carry the demo's sub-path.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: APP_NAME,
    short_name: APP_SHORT_NAME,
    description: `Open-source exam preparation for ${brandingFor(activeExam().meta.vendor).audience}.`,
    start_url: `${BASE_PATH}/`,
    scope: `${BASE_PATH}/`,
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: `${BASE_PATH}/icon-192.png`, sizes: "192x192", type: "image/png" },
      { src: `${BASE_PATH}/favicon.png`, sizes: "512x512", type: "image/png" },
    ],
  }
}
