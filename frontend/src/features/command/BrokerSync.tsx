/** What the broker's sync found before the last cycle (frontend-suite Requirement 4.3): FILLED, EXPIRED, CLOSED... */
import type { SyncEvent } from '@/api/client'
import { DecisionTag } from '@/ds/DecisionTag'

export function BrokerSync({ events, toBroker }: { events: SyncEvent[]; toBroker: boolean }) {
  if (!toBroker) return <p className="text-ink-3">Paper only: nothing reaches a broker, so there is nothing to sync.</p>
  if (events.length === 0) return <p className="text-ink-3">Nothing changed at the broker in the last cycle.</p>
  return (
    <ul className="divide-y divide-line">
      {events.map((e, i) => (
        <li key={`${e.trade_id}-${e.event}-${i}`} className="flex items-center gap-2 py-1.5">
          <DecisionTag event={e.event} />
          <span className="font-num text-ink">{e.instrument ?? '—'}</span>
          <span className="font-num text-small text-ink-3">trade {e.trade_id ?? '—'}</span>
        </li>
      ))}
    </ul>
  )
}
