import { PageShell } from "@/components/organisms/page-shell"
import { UnfinishedNotice } from "@/components/unfinished-notice"
import { activeExam } from "@/lib/exam"
import { sectionLabel } from "@/lib/progress"
import Link from "next/link"

export default function StudyPage() {
  return (
    <PageShell>
      <>
        <h1 className="sr-only text-2xl font-bold mb-2">STUDY SECTIONS</h1>
        <UnfinishedNotice need="study" />
        <p className="text-muted-foreground mb-8">
          Select a section to study. Topics mapped 1:1 to official exam outline.
        </p>

        <div className="space-y-6">
          {activeExam().study.sections.map((section, index) => (
            <section key={section.id} className="border-2 border-foreground">
              <div className="p-4 border-b-2 border-foreground bg-foreground text-background">
                <h2 className="font-bold">{sectionLabel(index + 1, section.weight)}</h2>
                <p className="text-sm text-background/70">{section.title}. {section.description}</p>
              </div>
              <div className="divide-y divide-foreground">
                {section.topics.map((topic) => (
                  <Link
                    key={topic.id}
                    href={`/study/${section.id}/${topic.id}`}
                    className="group block p-4 no-underline hover:bg-foreground hover:text-background"
                  >
                    <div className="flex justify-between items-center">
                      <span>{topic.title}</span>
                      <span className="text-muted-foreground group-hover:text-background/70">→</span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      </>
    </PageShell>
  )
}
