"use client"

import { StepNav, StepMiddle } from "@/components/step-nav"
import { useBreadcrumb } from "@/components/crumb-slot"
import { useState, useMemo, useEffect, useRef } from "react"
import { Names } from "@/components/names"
import { saveAnswer } from "@/components/outbox"
import { CARDS_KEY, cardsResume, loadState, saveState } from "@/lib/resume"

type GlossaryItem = {
  // The glossary.yaml term name, which the saved mark names; term is its display label.
  key: string
  term: string
  definition: string
  category: string
}

type Props = {
  glossary: GlossaryItem[]
}

export function FlashcardsClient({ glossary }: Props) {
  const [currentIndex, setCurrentIndex] = useState(0)
  const [showDefinition, setShowDefinition] = useState(false)
  const [shuffledCards, setShuffledCards] = useState<GlossaryItem[]>([])
  const [knownCards, setKnownCards] = useState<Set<string>>(new Set())
  const [selectedCategory, setSelectedCategory] = useState<string>("all")
  const [isStarted, setIsStarted] = useState(false)
  const [unsaved, setUnsaved] = useState(0)
  const loaded = useRef(false)

  const categories = useMemo(() => {
    const cats = new Set(glossary.map((g) => g.category))
    return ["all", ...Array.from(cats)]
  }, [glossary])

  // Reopens a session in progress, unless a term in it has left the glossary.
  // True once the last card has been marked: only then is the session complete, so the last card can be marked like any other.
  const [finished, setFinished] = useState(false)

  useEffect(() => {
    const byKey = new Map(glossary.map((g) => [g.key, g]))
    const saved = cardsResume(loadState(window.localStorage, CARDS_KEY), new Set(byKey.keys()))
    if (saved) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads browser-only state after hydration, so the server and first client render match
      setSelectedCategory(saved.category)
      setShuffledCards(saved.order.map((key) => byKey.get(key)).filter((g): g is GlossaryItem => g !== undefined))
      setCurrentIndex(saved.index)
      setKnownCards(new Set(saved.known))
      setFinished(saved.finished)
      setIsStarted(true)
    }
    loaded.current = true
  }, [glossary])

  useEffect(() => {
    if (!loaded.current) return
    saveState(
      window.localStorage,
      CARDS_KEY,
      isStarted && shuffledCards.length > 0
        ? { category: selectedCategory, order: shuffledCards.map((g) => g.key), index: currentIndex, known: [...knownCards], finished }
        : null,
    )
  }, [isStarted, selectedCategory, shuffledCards, currentIndex, knownCards, finished])

  const startSession = (category: string = selectedCategory, atEnd = false) => {
    setFinished(false)
    setSelectedCategory(category)
    const filtered = category === "all" ? glossary : glossary.filter((g) => g.category === category)
    setShuffledCards([...filtered].sort(() => Math.random() - 0.5))
    setCurrentIndex(atEnd ? Math.max(filtered.length - 1, 0) : 0)
    setShowDefinition(false)
    setKnownCards(new Set())
    setIsStarted(true)
  }

  const mark = (know: boolean) => {
    const key = shuffledCards[currentIndex].key
    setKnownCards((prev) => {
      const next = new Set(prev)
      if (know) next.add(key)
      else next.delete(key)
      return next
    })
    if (currentIndex === shuffledCards.length - 1) setFinished(true)
    void saveAnswer("flashcard", [key], know ? [] : [key]).then((kept) => {
      if (!kept) setUnsaved((count) => count + 1)
    })
    handleNext()
  }

  // At the end of a section's cards, Next opens the next section's; after the last section, or after All, it ends the session.
  const sections = categories.filter((category) => category !== "all")
  const at = sections.indexOf(selectedCategory)
  const previousCategory = at < 0 ? null : (sections[at - 1] ?? null)
  const nextCategory = at < 0 ? null : (sections[at + 1] ?? null)

  const handleKnow = () => mark(true)

  const handleDontKnow = () => mark(false)

  const handleNext = () => {
    setShowDefinition(false)
    if (currentIndex < shuffledCards.length - 1) {
      setCurrentIndex(currentIndex + 1)
    }
  }

  const handlePrev = () => {
    setFinished(false)
    setShowDefinition(false)
    if (currentIndex > 0) {
      setCurrentIndex(currentIndex - 1)
    }
  }

  const handleReset = () => {
    setFinished(false)
    setIsStarted(false)
    setCurrentIndex(0)
    setShowDefinition(false)
    setKnownCards(new Set())
  }

  // Once a session starts, the same fixed breadcrumb as the other pages: FLASHCARDS / the section. FLASHCARDS ends the session.
  useBreadcrumb(isStarted ? [{ label: "FLASHCARDS", onClick: handleReset }, { label: selectedCategory === "all" ? "ALL" : selectedCategory.toUpperCase() }] : null)

  if (!isStarted) {
    return (
      <div>
        <h1 className="sr-only text-2xl font-bold mb-2">FLASHCARDS</h1>
        <p className="text-muted-foreground mb-8">Term recall practice from official terminology.</p>

        <div className="border-2 border-foreground mb-6">
          <div className="p-4 border-b border-foreground bg-muted">
            <span className="font-bold">SELECT CATEGORY</span>
          </div>
          <div className="p-4 flex flex-wrap gap-2">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`border border-foreground px-3 py-1 text-sm ${selectedCategory === cat ? "bg-foreground text-background" : "hover:bg-foreground hover:text-background"}`}
              >
                {cat.toUpperCase()} (
                {cat === "all" ? glossary.length : glossary.filter((g) => g.category === cat).length})
              </button>
            ))}
          </div>
        </div>

        <div className="border-2 border-foreground p-4 mb-6">
          <h2 className="font-bold mb-2">HOW IT WORKS</h2>
          <ul className="text-sm space-y-1 text-muted-foreground">
            <li>→ Cards show term first, click to reveal definition</li>
            <li>→ Mark &quot;KNOW&quot; or &quot;DON&apos;T KNOW&quot; to track progress</li>
            <li>→ Cards are shuffled each session</li>
            <li>→ No spaced repetition - simple recall practice</li>
          </ul>
        </div>

        <button
          onClick={() => startSession()}
          className="w-full border-2 border-foreground p-4 font-bold hover:bg-foreground hover:text-background"
        >
          START SESSION (
          {selectedCategory === "all"
            ? glossary.length
            : glossary.filter((g) => g.category === selectedCategory).length}{" "}
          CARDS) →
        </button>
      </div>
    )
  }

  const card = shuffledCards[currentIndex]
  const progress = Math.round((currentIndex / shuffledCards.length) * 100)
  const isComplete = finished

  return (
    <div>
      <h1 className="sr-only text-2xl font-bold mb-6">FLASHCARDS</h1>

      {/* Progress */}
      <div className="border-2 border-foreground p-4 mb-6">
        <div className="flex justify-between text-sm mb-2">
          <span>
            Card {currentIndex + 1} / {shuffledCards.length}
          </span>
          <span>
            Known: {knownCards.size} ({Math.round((knownCards.size / shuffledCards.length) * 100)}%)
          </span>
        </div>
        <div className="h-2 border border-foreground">
          <div className="h-full bg-foreground" style={{ width: `${progress}%` }} />
        </div>
      </div>

      {/* Card */}
      <div
        className="border-2 border-foreground mb-6 cursor-pointer min-h-[200px] flex flex-col"
        onClick={() => setShowDefinition(!showDefinition)}
      >
        <div className="p-2 border-b border-foreground bg-muted text-xs text-muted-foreground flex justify-between">
          <span>{card.category.toUpperCase()}</span>
          <span>CLICK TO {showDefinition ? "HIDE" : "REVEAL"}</span>
        </div>
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="text-center">
            <div className="text-xl font-bold mb-4"><Names text={card.term} /></div>
            {showDefinition && (
              <div className="text-muted-foreground border-t border-foreground pt-4 mt-4"><Names text={card.definition} /></div>
            )}
          </div>
        </div>
      </div>

      {/* Actions */}
      {showDefinition && !finished && (
        <div className="flex gap-4 mb-6">
          <button onClick={handleDontKnow} className="flex-1 border-2 border-foreground p-3 hover:bg-foreground hover:text-background">
            DON&apos;T KNOW
          </button>
          <button
            onClick={handleKnow}
            className="flex-1 border-2 border-foreground p-3 bg-foreground text-background hover:bg-background hover:text-foreground"
          >
            KNOW ✓
          </button>
        </div>
      )}

      {/* Complete */}
      {isComplete && (
        <div className="border-2 border-foreground p-6 mb-6 bg-foreground text-background text-center">
          <div className="text-2xl font-bold mb-2">SESSION COMPLETE</div>
          <div>
            You marked {knownCards.size} / {shuffledCards.length} cards as known (
            {Math.round((knownCards.size / shuffledCards.length) * 100)}%)
          </div>
        </div>
      )}

      {/* Navigation */}
      <StepNav
        kind="card"
        previous={currentIndex === 0 ? (previousCategory ? { onClick: () => startSession(previousCategory, true) } : { onClick: handlePrev, disabled: true }) : { onClick: handlePrev }}
        next={{ onClick: currentIndex === shuffledCards.length - 1 ? (nextCategory ? () => startSession(nextCategory) : handleReset) : handleNext }}
        middle={<StepMiddle onClick={handleReset} label="End session" short="END">END SESSION</StepMiddle>}
        placement="items-center"
      />
      {unsaved > 0 && <p role="alert" className="mt-6 font-bold">{unsaved === 1 ? "1 mark was" : `${unsaved} marks were`} not saved. This device could not keep it and the Mac could not be reached.</p>}
    </div>
  )
}
