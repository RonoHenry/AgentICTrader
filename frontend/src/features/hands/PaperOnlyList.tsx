/** Paper trades the broker never got (frontend-suite Requirement 9.4): each with the bridge's decision and why. */
import type { PaperOnly } from '@/api/client'
import { DecisionTag } from '@/ds/DecisionTag'
import { Price, R } from '@/ds/numbers'
import { SideTag } from '@/ds/SideTag'

export function PaperOnlyList({ items, digits }: { items: PaperOnly[]; digits: Record<string, number> }) {
  if (items.length === 0) return <p className="text-ink-3">Every paper trade reached the broker.</p>
  return (
    <ul aria-label="Paper trades the broker never got" className="divide-y divide-line">
      {items.map((p) => (
        <li key={p.order_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
          <span className="font-num font-semibold text-ink">{p.market}</span>
          {p.direction && <SideTag side={p.direction} />}
          <span className="text-small text-ink-2">fill {p.fill != null ? <Price value={p.fill} digits={digits[p.market] ?? 5} /> : '—'}</span>
          <span className="text-small text-ink-2">{p.state === 'OPEN' ? 'open on paper' : <R value={p.net_r} />}</span>
          <DecisionTag event={p.decision} reason={p.reason} />
          {p.detail && <span className="font-voice text-small text-ink-3">{p.detail}</span>}
        </li>
      ))}
    </ul>
  )
}
