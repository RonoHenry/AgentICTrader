'use client'
/**
 * The kill switch's dialog (frontend-suite Requirement 10.3): what the runner will do, read from its ledger (each
 * position it will close at market, the pending orders it will cancel), an optional note, and Cancel focused first.
 * Only "Kill now" sends anything.
 */
import { useRef, useState } from 'react'

import { useLedger } from '@/api/queries'
import { Dialog } from '@/ds/Dialog'

export function KillDialog({ open, onClose, onKill }:
  { open: boolean; onClose: () => void; onKill: (note: string | null) => void }) {
  const ledger = useLedger({ enabled: open })
  const cancel = useRef<HTMLButtonElement>(null)
  const [note, setNote] = useState('')
  const book = ledger.data?.state === 'OK' ? ledger.data.data : null
  const positions = book?.trades.filter((t) => t.status === 'OPEN') ?? []
  const pending = book?.trades.filter((t) => t.status === 'PENDING') ?? []
  const tickets = (ids: string[]) => `${ids.length === 1 ? 'ticket' : 'tickets'} ${ids.join(', ')}`

  return (
    <Dialog open={open} title="Kill switch" onClose={() => { setNote(''); onClose() }} initialFocus={cancel}>
      <p className="mb-2 text-ink-2">The runner will, within 5 seconds:</p>
      <ul className="mb-3 list-disc space-y-1 pl-5 text-ink">
        {ledger.isPending && <li className="text-ink-3">reading its ledger…</li>}
        {!ledger.isPending && !book && (
          <li className="text-ink-2">find nothing at a broker: the runner is on paper, or has placed nothing yet</li>
        )}
        {positions.map((t) => (
          <li key={t.trade_id}>
            close {t.market} at market <span className="font-num text-small text-ink-3">trade {t.trade_id} · {tickets(t.tickets)}</span>
          </li>
        ))}
        <li>cancel {pending.length} pending {pending.length === 1 ? 'order' : 'orders'}
          {pending.length > 0 && <span className="font-num text-small text-ink-3"> ({pending.map((t) => t.market).join(', ')})</span>}
        </li>
        <li>send nothing until you press Resume</li>
      </ul>
      <p className="mb-3 text-small text-ink-2">The machine keeps running on paper, so its record goes on.</p>
      <label className="mb-4 block text-small text-ink-2">
        Note (optional)
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200}
          className="mt-1 block w-full rounded-ctl border border-edge bg-panel-2 px-2 py-1 text-body text-ink" />
      </label>
      <div className="flex justify-end gap-2">
        <button type="button" ref={cancel} onClick={() => { setNote(''); onClose() }}
          className="rounded-ctl border border-edge px-3 py-1.5 text-ink">Cancel</button>
        <button type="button" onClick={() => { onKill(note.trim() || null); setNote('') }}
          className="rounded-ctl border border-crit bg-crit-soft px-3 py-1.5 font-semibold text-ink">
          <span aria-hidden="true">■ </span>Kill now
        </button>
      </div>
    </Dialog>
  )
}
