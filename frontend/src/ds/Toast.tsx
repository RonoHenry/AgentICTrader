/**
 * The alerts tray (frontend-suite Requirements 4.5, 18.2). The usual is said politely (a status region); a critical
 * one, such as a halt, a kill result or a stale runner, is said at once (an alert region). Both regions are always
 * there, so a screen reader hears what arrives in them.
 */
import { X } from 'lucide-react'

import { cn } from '@/lib/utils'

export type Toast = { id: string; tone: 'info' | 'warn' | 'crit'; text: string }

const EDGE = { info: 'border-l-edge', warn: 'border-l-warn', crit: 'border-l-crit' }

function Item({ toast, onDismiss }: { toast: Toast; onDismiss: (id: string) => void }) {
  return (
    <div data-tone={toast.tone}
      className={cn('flex items-start gap-2 rounded-ctl border border-l-4 border-line-2 bg-panel-2 px-3 py-2 text-ink shadow-overlay',
        EDGE[toast.tone])}>
      <p className="flex-1 text-body">{toast.text}</p>
      <button type="button" aria-label={`Dismiss: ${toast.text}`} onClick={() => onDismiss(toast.id)}
        className="rounded-ctl p-0.5 text-ink-3 hover:text-ink">
        <X aria-hidden="true" size={14} />
      </button>
    </div>
  )
}

export function ToastRegion({ toasts, onDismiss, inline = false }:
  { toasts: Toast[]; onDismiss: (id: string) => void; inline?: boolean }) {
  return (
    <div className={cn('grid w-80 gap-2', !inline && 'fixed bottom-4 right-4 z-40')}>
      <div role="status" aria-live="polite" className="grid gap-2">
        {toasts.filter((t) => t.tone !== 'crit').map((t) => <Item key={t.id} toast={t} onDismiss={onDismiss} />)}
      </div>
      <div role="alert" aria-live="assertive" className="grid gap-2">
        {toasts.filter((t) => t.tone === 'crit').map((t) => <Item key={t.id} toast={t} onDismiss={onDismiss} />)}
      </div>
    </div>
  )
}
