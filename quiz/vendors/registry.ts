// The only place the vendors are listed. The app reaches a vendor's code through here, never by its folder.
import type { VendorManifest } from "../lib/vendor.ts"
import { googleVendor } from "./google/vendor.ts"

export const vendors: readonly VendorManifest[] = [googleVendor]

export { courseBundle as vendorCourseBundle } from "./google/reading/course-text.ts"
export { cleanLessonText, splitKnowledgeCheck } from "./google/reading/lesson-text.ts"
export { manifestFile, manifestProblem, readManifest, textHash } from "./google/reading/reading-crawl.ts"
export { knowledgeCheckLink } from "./google/reading/knowledge-check.ts"
export { reviewUrl } from "./google/reading/urls.ts"
