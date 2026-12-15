import { readJsonBody } from "./body.ts"
import { sameOrigin } from "./origin.ts"
import { startNightPreload } from "./night-preload.ts"
import { recordExamSwitch } from "./exam-audit.ts"
import { examId, listExams, selectedExamProblem, setActiveExam } from "./exam.ts"
import { readingRefusal } from "./reading-provider.ts"

// Switches the exam this install serves, for every device. Like Reset, only a page on one of this Mac's own
// names may ask, and it must name an exam that is in exams/.
// onSwitched: what runs after a successful switch (the new exam's Night recording starts); a test passes its own.
// The route handler is postExam below, which takes only the request, as Next calls it with a second argument of its own.
export async function switchExam(request: Request, onSwitched: () => void): Promise<Response> {
  if (!sameOrigin(request) || request.headers.get("content-type") !== "application/json") return Response.json({ ok: false }, { status: 400 })
  const body = await readJsonBody(request)
  const exam = body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).length === 1 ? (body as { exam?: unknown }).exam : undefined
  if (typeof exam !== "string") return Response.json({ ok: false }, { status: 400 })
  // A choice that cannot be served is exactly when the exam is switched, so it is recorded, not thrown.
  const from = selectedExamProblem() === null ? examId() : "an exam that could not be served"
  // An exam whose reading file its vendor refuses would be saved and then shown as an error on every page, so it is refused here, as
  // the loader refused it before the host rule moved into the vendor's code. Only a listed exam is looked up: the name is a request's.
  if (!listExams().some((listed) => listed.id === exam) || readingRefusal(exam) !== null) return Response.json({ ok: false }, { status: 400 })
  if (!setActiveExam(exam)) return Response.json({ ok: false }, { status: 400 })
  recordExamSwitch(from, exam)
  // The new exam's Night reading recording starts building now, not when its page is first opened.
  onSwitched()
  return Response.json({ ok: true, exam })
}

// What the route runs after a switch. An object, so a test can replace it and watch the route call it.
export const examRoute = { onSwitched: startNightPreload }

export function postExam(request: Request): Promise<Response> {
  return switchExam(request, () => examRoute.onSwitched())
}
