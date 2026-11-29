/** A key, as the `?` list and the hints show it (frontend-suite Requirement 1.4). */
import type { ReactNode } from 'react'

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex min-w-5 items-center justify-center rounded-ctl border border-edge bg-panel-2 px-1 font-num
      text-label text-ink">
      {children}
    </kbd>
  )
}
