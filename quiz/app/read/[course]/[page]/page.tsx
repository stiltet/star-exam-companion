import Link from "next/link"
import { notFound } from "next/navigation"
import { RouteHold } from "@/components/route-hold"
import { PageShell } from "@/components/organisms/page-shell"
import { CourseTextError } from "@/components/course-text-error"
import { ReadAloud } from "@/components/read-aloud"
import { PageNav } from "@/components/page-nav"
import { ActionLink } from "@/components/atoms/button"
import { courseBundle } from "@/lib/reading-provider"
import { knowledgeCheckLink } from "@/vendors/registry"
import { activeExam } from "@/lib/exam"
import { courseById, nextReading, previousLesson, reading } from "@/lib/reading"
import { reviewUrl } from "@/vendors/registry"
import { brandingFor } from "@/vendors/registry-data"

export const dynamic = "force-dynamic"

type Props = { params: Promise<{ course: string; page: string }> }

export default async function ReadingPage({ params }: Props) {
  const { course: courseId, page: pageId } = await params
  const exam = activeExam()
  const { learningSite, readingSource } = brandingFor(exam.meta.vendor)
  const courses = exam.courses
  // The order /read lists: courses with text, then the ones without.
  const ordered = [...courses, ...exam.noReading]
  const course = courseById(courses, courseId)
  if (!course) notFound()
  const loaded = await courseBundle(course)

  if (!loaded.ok) {
    return (
      <RouteHold>
      <PageShell>
        <>
          <CourseTextError detail={loaded.error} again={`/read/${course.id}/${pageId}`} problem={loaded.problem} />
        </>
      </PageShell>
      </RouteHold>
    )
  }

  const page = reading(loaded.bundle, pageId)
  if (!page) notFound()
  const list = loaded.pages
  const at = list.findIndex((entry) => entry.id === pageId)
  // The reading on Google, where its review is done and its videos play.
  const google = reviewUrl(course, loaded.ids, list.length, at)
  // A private course's video opens the video lesson itself on Google Skills; its page id is the video's number.
  const watch = course.provider === "private" ? { url: `${course.path}/course_templates/${course.template}/video/${pageId}`, direct: true } : google
  // A private lesson's knowledge check is done on the lesson's own page on Google Skills; the manifest saved its address.
  const lessonHref = loaded.lessonHrefs?.[pageId]
  const check = knowledgeCheckLink(course.path, lessonHref, google.url)
  const previous = previousLesson(course, list, pageId)
  const following = nextReading(course, list, pageId, ordered)

  return (
    <RouteHold>
    <PageShell breadcrumb={[{ label: "READ ALOUD", href: "/read" }, { label: `COURSE ${course.id}`, href: `/read/${course.id}` }, { label: `${at + 1} of ${list.length}` }]} variant="reading">
      <>
        <PageNav kind="lesson" previous={previous} next={following} where="top" placement="mb-6" />
        <ReadAloud
          key={`${course.id}/${pageId}`}
          place={`${course.id}/${pageId}`}
          title={page.title}
          paragraphs={page.paragraphs}
          next={following}
          review={page.review ? (course.provider === "private" ? check : google) : null}
          reviewAt={page.reviewAt}
          video={page.videoAt.length > 0 ? watch : null}
          source={readingSource}
          videoAt={page.videoAt}
        />
        {/* Every lesson can be opened on Google Skills, where it is ticked off and its videos play. */}
        <ActionLink variant="outlined" placement="mt-6 w-full" href={google.url} newTab>{`OPEN IN ${learningSite.toUpperCase()}`}</ActionLink>
        <PageNav kind="lesson" previous={previous} next={following} where="bottom" placement="mt-6" />
      </>
    </PageShell>
    </RouteHold>
  )
}
