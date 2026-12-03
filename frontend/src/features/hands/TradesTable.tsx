/**
 * The broker's trades (frontend-suite Requirement 9.2): each trade's tickets (a part and a rest when split), its
 * levels at the market's digits, whether the rest's stop moved to break-even, its status and result, and whether it
 * agrees with the paper (= or DIVERGED, with why).
 */
import type { BrokerBook, BrokerTrade } from '@/api/client'
import { type Column, DataTable } from '@/ds/DataTable'
import { Money, Price, R } from '@/ds/numbers'
import { SideTag } from '@/ds/SideTag'
import { Tag } from '@/ds/Tag'
import { formatTime } from '@/lib/time'

import { divergedTitle } from './divergence'

function level(t: BrokerTrade, value: number | null | undefined, digits: Record<string, number>) {
  return value == null ? <span className="text-ink-3">—</span> : <Price value={value} digits={digits[t.market] ?? 5} />
}

function breakEven(t: BrokerTrade) {
  if (t.break_even === true) return <Tag tone="agent">moved</Tag>
  if (t.break_even === false) return <span className="text-ink-2">not yet</span>
  return <span className="text-ink-3">{t.split ? '—' : 'no partial'}</span>
}

function result(t: BrokerTrade) {
  if (t.result_r != null || t.result_money != null) {
    return (
      <span className="flex flex-col items-end">
        <R value={t.result_r} />
        {t.result_money != null && <Money value={t.result_money} className="text-small text-ink-2" />}
      </span>
    )
  }
  return <span title={t.result_note ?? undefined} className="text-ink-3">{t.status === 'CLOSED' ? 'no result yet' : '—'}</span>
}

export function TradesTable({ book, digits }: { book: BrokerBook; digits: Record<string, number> }) {
  const columns: Column<BrokerTrade>[] = [
    { key: 'market', header: 'Market', cell: (t) => <span className="font-num font-semibold text-ink">{t.market}</span>, sort: (t) => t.market },
    { key: 'trade', header: 'Trade', cell: (t) => (
      <span className="flex flex-col"><span className="font-num text-ink">{t.trade_id}</span>
        <span className="font-num text-small text-ink-3">order {t.order_id ?? '—'}</span></span>
    ) },
    { key: 'side', header: 'Side', cell: (t) => <SideTag side={t.direction} /> },
    { key: 'tickets', header: 'Tickets', cell: (t) => (
      <span className="flex flex-col"><span className="text-ink">{t.split ? 'part + rest' : 'single'}</span>
        <span className="font-num text-small text-ink-3">{t.tickets.join(' · ')}</span></span>
    ) },
    { key: 'fill', header: 'Fill', cell: (t) => level(t, t.fill, digits), align: 'right' },
    { key: 'stop', header: 'Stop', cell: (t) => level(t, t.stop, digits), align: 'right' },
    { key: 'target', header: 'Target', cell: (t) => level(t, t.target, digits), align: 'right' },
    { key: 'be', header: 'Break-even', cell: breakEven },
    { key: 'status', header: 'Status', cell: (t) => (
      <span className="flex flex-col"><span className="font-num text-ink">{t.status}</span>
        <span className="text-small text-ink-3">{t.closed_at ? formatTime(t.closed_at, { seconds: false }) : t.placed_at ? formatTime(t.placed_at, { seconds: false }) : ''}</span></span>
    ), sort: (t) => t.status },
    { key: 'result', header: 'Result', cell: result, align: 'right', sort: (t) => t.result_r ?? -Infinity },
    { key: 'paper', header: 'Paper', cell: (t) => t.diverged.length === 0
      ? <span className="text-ink-2" title="the broker's trade agrees with the paper">=</span>
      : <span title={divergedTitle(t.diverged.map((d) => `${d.code}: ${d.detail}`))}><Tag tone="crit">DIVERGED</Tag></span> },
  ]
  return <DataTable<BrokerTrade> label="Broker trades" columns={columns} rows={book.trades} rowKey={(t) => t.trade_id}
                                 empty="No broker trade yet." />
}
