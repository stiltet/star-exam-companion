"use client"

import { useState } from "react"
import { ActionButton } from "@/components/atoms/button"
import { Select } from "@/components/atoms/select"
import { Text } from "@/components/atoms/text"
import { sendNow } from "@/components/outbox"
import { stopStoringVoice } from "@/components/voice-cache"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { resumePageFetches } from "@/lib/exam-header"

type Props = {
  exams: { id: string; title: string }[]
  current: string
}

// Switches the exam every device on this Mac studies. Each exam keeps its own scores and its own
// stored data, so a switch never mixes them and switching back finds everything where it was.
export function ExamSwitcher({ exams, current }: Props) {
  const [switching, setSwitching] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [loadFailed, setLoadFailed] = useState<string | null>(null)
  // The window: whether it is open, and the exam picked in it.
  const [open, setOpen] = useState(false)
  const [pick, setPick] = useState(current)
  const title = (id: string) => exams.find((exam) => exam.id === id)?.title ?? id

  async function loadSwitchedExam(exam: string) {
    if (!await resumePageFetches({ examChanged: true })) {
      setSwitching(false)
      setLoadFailed(exam)
      setMessage(`The Mac now serves ${title(exam)}, but this device could not update its offline worker. Try loading again.`)
      return
    }
    setLoadFailed(null)
    setMessage(`Switched to ${title(exam)}`)
    // The home page of the new exam, as a full load, so every page, table and menu is the new exam's.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load, so every page, table and menu is the new exam's
    window.setTimeout(() => window.location.assign("/"), 800)
  }

  async function switchExam(exam: string) {
    setSwitching(true)
    setLoadFailed(null)
    setMessage(`Switching to ${title(exam)}…`)
    // Answers still on this device reach the Mac first, while it still serves the exam they belong to.
    await sendNow()
    let ok = false
    try {
      const response = await fetch("/api/exam", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ exam }),
      })
      ok = ((await response.json()) as { ok?: boolean }).ok === true
    } catch {
      // The Mac did not answer, or answered with no JSON: shown below as a failed switch.
    }
    if (!ok) {
      setSwitching(false)
      setMessage("The exam was not switched. Check that the Mac is reachable and that this exam's content is complete, then try again.")
      return
    }
    // Clips still downloading belong to the exam being left; the next page stores the new exam's. Only now, so a
    // failed switch leaves the voice downloads of the exam still studied running.
    stopStoringVoice()
    await loadSwitchedExam(exam)
  }

  return (
    <div className="contents">
      {/* One button on every device, and the dropdown is in the window it opens. Switch exam with the exam in use picked only closes the window. */}
      <div className="shrink-0">
        <ActionButton variant="quick" disabled={switching} onClick={() => { setPick(current); setOpen(true) }}>Switch exam</ActionButton>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>Switch exam</DialogTitle>
              <DialogDescription>
                Study, Practice, Voice Quiz, the Test exam, Flashcards and Progress all show the exam you pick from now on, on every device. {title(current)} keeps its scores and comes back as you left it when you switch back. A device that is offline changes the next time it reaches the Mac.
              </DialogDescription>
            </DialogHeader>
            <label className="sr-only" htmlFor="exam-choice">Exam</label>
            <Select id="exam-choice" value={pick} onChange={(event) => setPick(event.target.value)}>
              {exams.map((exam) => (
                <option key={exam.id} value={exam.id}>{exam.title}</option>
              ))}
            </Select>
            <DialogFooter>
              <ActionButton variant="outlined" onClick={() => setOpen(false)}>Cancel</ActionButton>
              <ActionButton variant="filled" onClick={() => { const chosen = pick; setOpen(false); if (chosen !== current) void switchExam(chosen) }}>Switch exam</ActionButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      {/* Announced as it changes, so a screen-reader user hears the progress and the outcome. */}
      <Text variant="strong" role={loadFailed ? "alert" : "status"} placement={message ? "min-w-0 basis-full text-left sm:flex-1 sm:basis-48 sm:text-right" : "sr-only"}>{message ?? ""}</Text>
      {loadFailed && (
        <ActionButton variant="quick" disabled={switching} onClick={() => {
          setSwitching(true)
          setMessage("Checking the offline worker…")
          void loadSwitchedExam(loadFailed)
        }}>Try loading again</ActionButton>
      )}
    </div>
  )
}
