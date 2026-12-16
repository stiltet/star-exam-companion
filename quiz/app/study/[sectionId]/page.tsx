import { PageShell } from "@/components/organisms/page-shell"
import { activeExam } from "@/lib/exam"
import { sectionLabel } from "@/lib/progress"
import { StepNav } from "@/components/step-nav"
import Link from "next/link"
import { notFound } from "next/navigation"

type Props = {
  params: Promise<{ sectionId: string }>
}

// Every section is known at build time, so the online demo can export its pages.
export function generateStaticParams() {
  const params = activeExam().study.sections.map((section) => ({ sectionId: section.id }))
  // An unfinished exam has no sections, and a static export needs at least one route: the placeholder is answered with "not found".
  return params.length > 0 ? params : [{ sectionId: "none" }]
}

export default async function SectionPage({ params }: Props) {
  const { sectionId } = await params

  const section = activeExam().study.sections.find((s) => s.id === sectionId)
  if (!section) notFound()

  const sectionIndex = activeExam().study.sections.findIndex((s) => s.id === sectionId)
  const label = sectionLabel(sectionIndex + 1, section.weight)
  const prevSection = sectionIndex > 0 ? activeExam().study.sections[sectionIndex - 1] : null
  const nextSection = sectionIndex < activeExam().study.sections.length - 1 ? activeExam().study.sections[sectionIndex + 1] : null

  return (
    <PageShell breadcrumb={[{ label: "STUDY", href: "/study" }, { label: label.toUpperCase() }]}>
      <>
        <StepNav where="top"
          kind="section"
          previous={prevSection ? { href: `/study/${prevSection.id}`, hint: sectionLabel(sectionIndex, prevSection.weight) } : null}
          next={nextSection ? { href: `/study/${nextSection.id}`, hint: sectionLabel(sectionIndex + 2, nextSection.weight) } : null}
          placement="mb-6"
        />
        {/* Header */}
        <header className="border-2 border-foreground p-6 mb-6 bg-foreground text-background">
          <h1 className="text-2xl font-bold">{label}</h1>
          <p className="text-background/70 mt-1">{section.title}. {section.description}</p>
        </header>

        {/* Topics */}
        <section className="mb-8">
          <h2 className="text-lg font-bold border-b-2 border-foreground pb-2 mb-4">TOPICS ({section.topics.length})</h2>
          <div className="divide-y-2 divide-foreground border-2 border-foreground">
            {section.topics.map((topic, index) => (
              <Link
                key={topic.id}
                href={`/study/${sectionId}/${topic.id}`}
                className="group block p-4 no-underline hover:bg-foreground hover:text-background"
              >
                <div className="flex justify-between items-start">
                  <div>
                    <span className="text-muted-foreground group-hover:text-background/70 mr-2">{String(index + 1).padStart(2, "0")}.</span>
                    <span className="font-medium">{topic.title}</span>
                  </div>
                  <span className="text-muted-foreground group-hover:text-background/70">→</span>
                </div>
                <p className="text-sm text-muted-foreground group-hover:text-background/70 mt-1 ml-6">{Array.isArray(topic.concepts) ? topic.concepts.length : 0} concepts</p>
              </Link>
            ))}
          </div>
        </section>

        {/* Section Navigation */}
        <StepNav where="bottom"
          kind="section"
          previous={prevSection ? { href: `/study/${prevSection.id}`, hint: sectionLabel(sectionIndex, prevSection.weight) } : null}
          next={nextSection ? { href: `/study/${nextSection.id}`, hint: sectionLabel(sectionIndex + 2, nextSection.weight) } : null}
          placement="border-t-2 border-foreground pt-6"
        />
      </>
    </PageShell>
  )
}
