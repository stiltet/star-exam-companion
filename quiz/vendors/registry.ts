// The only place the vendors are listed. The app reaches a vendor's code through here, never by its folder (docs/architecture.md).
export { GENERIC_BRANDING, brandingFor, vendorOf, vendors } from "./registry-data.ts"

export { courseBundle as vendorCourseBundle } from "./google/reading/course-text.ts"
export { cleanLessonText, splitKnowledgeCheck } from "./google/reading/lesson-text.ts"
export { manifestFile, manifestProblem, readManifest, textHash } from "./google/reading/reading-crawl.ts"
export { knowledgeCheckLink } from "./google/reading/knowledge-check.ts"
export { coursePageUrl, reviewUrl } from "./google/reading/urls.ts"
