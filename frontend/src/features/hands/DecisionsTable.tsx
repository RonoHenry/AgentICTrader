'use client'
/**
 * The bridge's decisions (frontend-suite Requirement 9.1): newest first, filtered by the decision and by the reason.
 * The filters live in the URL as well (Requirement 1.5), and the first one is the screen's `/` target.
 */
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useId, useMemo, useState } from 'react'

import type { BridgeDecision } from '@/api/client'
import { type Column, DataTable } from '@/ds/DataTable'
import { DecisionTag } from '@/ds/DecisionTag'
import { formatTime } from '@/lib/time'

const ALL = 'ALL'

function Filter({ label, value, options, onChange, first = false }:
  { label: string; value: string; options: string[]; onChange: (v: string) => void; first?: boolean }) {
  const id = useId()
  return (
    <span className="inline-flex items-center gap-1.5">
      <label htmlFor={id} className="text-small text-ink-2">{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} data-filter={first ? '' : undefined}
        className="rounded-ctl border border-edge bg-panel-2 px-1.5 py-0.5 text-small text-ink">
        <option value={ALL}>All</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </span>
  )
}

export function DecisionsTable({ decisions }: { decisions: BridgeDecision[] }) {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const [event, setEvent] = useState(params.get('event') ?? ALL)
  const [reason, setReason] = useState(params.get('reason') ?? ALL)

  useEffect(() => {
    const next = new URLSearchParams()
    if (event !== ALL) next.set('event', event)
    if (reason !== ALL) next.set('reason', reason)
    const query = next.toString()
    if (query !== (params.toString() ?? '')) router.replace(`${pathname ?? ''}${query ? `?${query}` : ''}`, { scroll: false })
  }, [event, reason, params, pathname, router])

  const events = useMemo(() => [...new Set(decisions.map((d) => d.event))].sort(), [decisions])
  const reasons = useMemo(() => [...new Set(decisions.map((d) => d.reason).filter((r): r is string => Boolean(r)))].sort(), [decisions])
  const rows = decisions.filter((d) => (event === ALL || d.event === event) && (reason === ALL || d.reason === reason))

  const columns: Column<BridgeDecision>[] = [
    { key: 'at', header: 'Time', cell: (d) => <time dateTime={d.at ?? undefined} className="font-num tabular-nums text-ink">{formatTime(d.at)}</time> },
    { key: 'market', header: 'Market', cell: (d) => <span className="font-num text-ink">{d.market}</span>, sort: (d) => d.market },
    { key: 'order', header: 'Order', cell: (d) => <span className="font-num text-ink-2">{d.order_id}</span> },
    { key: 'decision', header: 'Decision', cell: (d) => <DecisionTag event={d.event} reason={d.reason} /> },
    { key: 'detail', header: 'Detail', cell: (d) => <span className="font-voice text-ink-2">{d.detail ?? ''}</span> },
    { key: 'trade', header: 'Trade', cell: (d) => <span className="font-num text-ink-2">{d.trade_id ?? '—'}</span> },
    { key: 'followed', header: 'Followed', cell: (d) => <span className="text-ink-3">{d.followed ?? ''}</span> },
  ]
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3" role="group" aria-label="Filters">
        <Filter label="Decision" value={event} options={events} onChange={setEvent} first />
        <Filter label="Reason" value={reason} options={reasons} onChange={setReason} />
        <span className="text-small text-ink-3">{rows.length} of {decisions.length}</span>
      </div>
      <DataTable<BridgeDecision> label="Bridge decisions" columns={columns} rows={rows} rowKey={(d) => d.order_id}
        empty={decisions.length ? 'No decision matches these filters.' : 'No decision yet.'} />
    </div>
  )
}
