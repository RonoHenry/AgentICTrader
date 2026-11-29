/**
 * The markets (frontend-suite Requirement 4.1): each market's machine state and why, the thesis it holds (side, draw,
 * protected level, until when, in NY time), its last move, and the paper and the broker side by side, flagged
 * DIVERGED where they differ. FLAT with the runner's reason is a normal state. A row opens the market's chart.
 */
import type { BrokerBook, MarketStatus } from '@/api/client'
import { type Column, DataTable } from '@/ds/DataTable'
import { Price, R } from '@/ds/numbers'
import { SideTag } from '@/ds/SideTag'
import { StateChip } from '@/ds/StateChip'
import { Tag } from '@/ds/Tag'
import { formatNy } from '@/lib/time'

/** The known divergences of live-execution's design: what a small FILL usually is. */
const KNOWN = 'Known divergences: break-even moves up to a minute after the partial; a market order fills at the '
  + 'tick live and at the next bar\'s open on paper.'

/** A level's digits: the market's own, else a guess by size (shown the same way the chart would round it). */
function digitsOf(market: string, digits: Record<string, number>, value: number): number {
  return digits[market] ?? (value >= 1000 ? 1 : value >= 100 ? 2 : value >= 10 ? 3 : 5)
}

function Thesis({ m, digits }: { m: MarketStatus; digits: Record<string, number> }) {
  const th = m.theses[0]
  if (!th) return <span className="text-ink-3">—</span>
  return (
    <span className="flex flex-col items-start gap-0.5">
      <SideTag side={th.side} />
      <span className="text-small text-ink-2">
        draw {th.draw != null ? <Price value={th.draw} digits={digitsOf(m.market, digits, th.draw)} className="text-ink" /> : '—'}
        {' · '}protected {th.protected != null ? <Price value={th.protected} digits={digitsOf(m.market, digits, th.protected)} className="text-ink" /> : '—'}
      </span>
      <span className="text-small text-ink-3">until {formatNy(th.until, { seconds: false })}</span>
    </span>
  )
}

function Paper({ m }: { m: MarketStatus }) {
  if (m.state === 'IN_TRADE') return <Tag tone="agent">open</Tag>
  const trades = m.paper_trades ?? []
  const last = trades[trades.length - 1]
  if (!last) return <span className="text-ink-3">—</span>
  return <span className="flex items-baseline gap-1.5"><R value={last.net_r} /><span className="text-small text-ink-3">{last.reason}</span></span>
}

function Broker({ m, book }: { m: MarketStatus; book?: BrokerBook }) {
  const toBroker = m.broker_events !== null && m.broker_events !== undefined
  const trade = book?.trades.find((t) => t.market === m.market)
  const neverGot = book?.paper_only.filter((p) => p.market === m.market) ?? []
  const reasons = [...(trade?.diverged ?? []).map((d) => `${d.code}: ${d.detail}`),
                   ...neverGot.map((p) => `the broker never got order ${p.order_id}: ${p.decision}${p.reason ? ` · ${p.reason}` : ''}`)]
  if (!toBroker && !trade) return <span className="text-ink-3">paper only</span>
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {trade ? (
        <>
          <span className="font-num text-ink">{trade.status}</span>
          <SideTag side={trade.direction} />
        </>
      ) : <span className="text-ink-3">—</span>}
      {reasons.length > 0 && (
        <span title={`${reasons.join('\n')}\n\n${KNOWN}`}><Tag tone="crit">DIVERGED</Tag></span>
      )}
    </span>
  )
}

export function MarketsTable({ markets, digits, book, onOpen }:
  { markets: MarketStatus[]; digits: Record<string, number>; book?: BrokerBook; onOpen: (market: string) => void }) {
  const columns: Column<MarketStatus>[] = [
    { key: 'market', header: 'Market', cell: (m) => <span className="font-num font-semibold text-ink">{m.market}</span>, sort: (m) => m.market },
    { key: 'state', header: 'State', cell: (m) => (
      <span className="flex flex-col items-start gap-0.5"><StateChip state={m.state} /><span className="font-voice text-small text-ink-2">{m.why}</span></span>
    ) },
    { key: 'thesis', header: 'Thesis', cell: (m) => <Thesis m={m} digits={digits} /> },
    { key: 'last', header: 'Last move', cell: (m) => m.last ? (
      <span className="flex flex-col items-start gap-0.5">
        <time dateTime={m.last.at} className="font-num tabular-nums text-ink">{formatNy(m.last.at, { seconds: false })}</time>
        <span className="text-small text-ink-3">{`${m.last.frm.replace('_', ' ')} → ${m.last.to.replace('_', ' ')}`}</span>
      </span>
    ) : <span className="text-ink-3">—</span> },
    { key: 'paper', header: 'Paper', cell: (m) => <Paper m={m} /> },
    { key: 'broker', header: 'Broker', cell: (m) => <Broker m={m} book={book} /> },
  ]
  return <DataTable<MarketStatus> label="Markets" columns={columns} rows={markets} rowKey={(m) => m.market}
                                  onActivate={(m) => onOpen(m.market)} empty="No market in the runner's status." />
}
