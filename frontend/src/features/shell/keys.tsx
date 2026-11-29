'use client'
/**
 * The keys (frontend-suite Requirement 1.4): 1-9 open the screens, / focuses the screen's filter, ? lists the keys,
 * Esc closes a dialog. A key never changes trading: pause and the kill switch need a press of their own. The keys
 * are off while typing, with a modifier held, and while a dialog is open (it owns the keyboard then).
 */
import { useEffect, useRef } from 'react'

import { Dialog } from '@/ds/Dialog'
import { Kbd } from '@/ds/Kbd'

import { hrefFor, SCREENS } from './screens'

const TYPING = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

export function useKeys({ market, navigate, onHelp }: { market: string; navigate: (href: string) => void; onHelp: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.defaultPrevented) return
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || TYPING.has(target.tagName))) return
      if (document.querySelector('[role="dialog"]')) return
      const screen = SCREENS.find((s) => s.key === event.key)
      if (screen) {
        event.preventDefault()
        navigate(hrefFor(screen, market))
      } else if (event.key === '/') {
        const filter = document.querySelector<HTMLElement>('main [data-filter]')
        if (filter) {
          event.preventDefault()
          filter.focus()
        }
      } else if (event.key === '?') {
        event.preventDefault()
        onHelp()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [market, navigate, onHelp])
}

export function KeysHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null)
  const rows: [string, string][] = [
    ...SCREENS.map((s): [string, string] => [s.key, s.label]),
    ['/', 'the screen\'s filter or search'],
    ['?', 'this list'],
    ['Esc', 'close a dialog'],
  ]
  return (
    <Dialog open={open} title="Keys" onClose={onClose} initialFocus={close}>
      <dl className="mb-3 grid grid-cols-[3rem_1fr] gap-y-1 text-body">
        {rows.map(([key, what]) => (
          <div key={key} className="contents">
            <dt><Kbd>{key}</Kbd></dt>
            <dd className="text-ink-2">{what}</dd>
          </div>
        ))}
      </dl>
      <p className="mb-4 text-small text-ink-3">No key changes trading: pause and the kill switch need a press of their own.</p>
      <div className="flex justify-end">
        <button type="button" ref={close} onClick={onClose} className="rounded-ctl border border-edge px-3 py-1">Close</button>
      </div>
    </Dialog>
  )
}
