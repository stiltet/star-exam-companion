import type { ComponentProps } from "react"

// The quiz's select atom: a native dropdown, full width on a phone and as wide as its longest choice from sm
// up. The browser's own arrow sits against the border, so the select draws none and the atom draws a chevron with
// the same room on the right as the text has on the left. Its look lives here; the parent places it.
export function Select({ placement, children, ...props }: Omit<ComponentProps<"select">, "className"> & { placement?: string }) {
  return (
    <div className={["relative w-full sm:inline-block sm:w-auto", placement].filter(Boolean).join(" ")}>
      <select {...props} className="w-full appearance-none border-2 border-foreground bg-background text-foreground py-2 pl-3 pr-10 disabled:opacity-50">
        {children}
      </select>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-foreground" aria-hidden>
        <path d="m6 9 6 6 6-6" />
      </svg>
    </div>
  )
}
