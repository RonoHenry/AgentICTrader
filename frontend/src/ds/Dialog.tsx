'use client'
/**
 * A modal dialog (frontend-suite Requirement 10.3; the kill switch is its hardest case). It is named by its title,
 * keeps the focus inside both ways, closes on Escape or a press outside it, and gives the focus back to what opened
 * it. `initialFocus` names the button that takes the focus first: the safe one.
 */
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), '
  + '[tabindex]:not([tabindex="-1"])'

type Props = {
  open: boolean
  title: string
  onClose: () => void
  initialFocus?: RefObject<HTMLElement | null>
  children: ReactNode
}

export function Dialog({ open, title, onClose, initialFocus, children }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()

  useEffect(() => {
    if (!open) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const first = initialFocus?.current ?? panel.current?.querySelector<HTMLElement>(FOCUSABLE) ?? panel.current
    first?.focus()
    return () => opener?.focus()
  }, [open, initialFocus])

  if (!open || typeof document === 'undefined') return null

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key !== 'Tab' || !panel.current) return
    const focusable = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
    if (focusable.length === 0) return
    const [first, last] = [focusable[0], focusable[focusable.length - 1]]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-scrim p-4"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={onKeyDown}
        className="w-full max-w-md rounded-panel border border-line-2 bg-panel p-4 text-ink shadow-overlay">
        <h2 id={titleId} className="mb-3 text-title font-semibold">{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  )
}
