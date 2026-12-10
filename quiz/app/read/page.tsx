import { RouteHold } from "@/components/route-hold"
import { PageShell } from "@/components/organisms/page-shell"
import { ActionLink } from "@/components/atoms/button"
import { Text } from "@/components/atoms/text"
import { Heading } from "@/components/atoms/heading"
import { CourseCard } from "@/components/reading-progress"
import { FinishReadingNote } from "@/components/finish-reading-note"
import { courseBundle } from "@/lib/reading-provider"
import { brandingFor, GENERIC_BRANDING } from "@/vendors/registry-data"
import { readingCompletion } from "@/lib/reading-completion"
import { activeExam } from "@/lib/exam"

export const dynamic = "force-dynamic"

export default async function ReadPage() {
  // Each course's number of readings, so the list can say done or in progress. The bundles are
  // kept a day on the Mac; a course Google does not send just shows without its total.
  const exam = activeExam()
  const { learningSite } = brandingFor(exam.meta.vendor)
  // A vendor names its learning site; an exam with none says the path is linked, rather than "on the official course".
  const vendorNamesSite = learningSite !== GENERIC_BRANDING.learningSite
  const courses = exam.courses
  const loaded = await Promise.all(courses.map((course) => courseBundle(course)))
  const completion = readingCompletion(exam, loaded)
  return (
    <RouteHold>
    <PageShell>
      <>
        <Heading variant="page" placement="sr-only">Read Aloud</Heading>
        {!exam.meta.reading && (
          <>
            <Text variant="muted" placement="mb-6">Read Aloud has no course for {exam.meta.title} yet: this exam has no readable course text in the quiz.{exam.meta.learningPath ? (vendorNamesSite ? ` The official learning path is on ${learningSite}.` : " The official learning path is linked below.") : ""}</Text>
            {exam.meta.learningPath && <ActionLink variant="filled" href={exam.meta.learningPath} newTab>OFFICIAL LEARNING PATH</ActionLink>}
          </>
        )}
        {completion.notice && <Text variant="notice" role="status" placement="mb-6">{completion.notice}</Text>}
        {completion.notice && courses.some((course) => course.provider === "private") && <FinishReadingNote />}
        {exam.meta.reading && <Text variant="muted" placement="mb-6">Public learning-path readings and private copies saved on this server, read aloud in the Mac&apos;s voice. Pick a course.</Text>}
        {exam.meta.reading && <div className="divide-y-2 divide-foreground border-2 border-foreground">
          {/* One list in course order: a course with no reading text keeps its place and says why. */}
          {[
            ...courses.map((course, index) => ({ number: Number(course.id), course, index, none: undefined })),
            ...exam.noReading.map((none) => ({ number: Number(none.id), course: undefined, index: -1, none })),
          ].sort((a, b) => a.number - b.number).map(({ course, index, none }) => {
            if (none) return <CourseCard key={none.id} course={none.id} title={none.title} reason={none.why} noText />
            const result = loaded[index]
            return <CourseCard key={course.id} course={course.id} title={course.title} total={result?.ok ? result.pages.length : undefined} privateCopy={course.provider === "private" && result?.ok === true && result.pages.length > 0} />
          })}
        </div>}
        {exam.meta.reading && (
          <div className="mt-8">
            <ActionLink variant="outlined" placement="self-stretch" href="/read/night">Night reading</ActionLink>
          </div>
        )}
      </>
    </PageShell>
    </RouteHold>
  )
}
