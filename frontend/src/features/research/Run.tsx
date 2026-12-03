'use client'
/**
 * A backtest run (frontend-suite Requirement 13.2): what it ran, its net R per trade against flat, its equity in R and
 * its R distribution, its breakdowns as small tables, its trades (each opening on the chart at its fill with its
 * marks, Requirement 6.8), and its own report.html.
 */
import Link from 'next/link'
import { useEffect, useId, useMemo } from 'react'

import type { RunDetail, RunStats, RunTrade } from '@/api/client'
import { useRun, useRunTrades } from '@/api/queries'
import { LazyLineChart } from '@/charts/LazyLineChart'
import type { LineSeries } from '@/charts/LineChart'
import { formatWall, wallSeconds } from '@/charts/wall'
import { type Column, DataTable } from '@/ds/DataTable'
import { Panel } from '@/ds/Panel'
import { Tag } from '@/ds/Tag'
import { formatMoney, formatPct, formatR } from '@/lib/format'

import { histogram } from './histogram'
import { isoDay, RBar, ResearchNav, windowsText } from './parts'

const num = (v: number | null | undefined, digits = 2) => (v == null ? '—' : v.toFixed(digits))

function Overall({ run }: { run: RunDetail }) {
  const o = run.overall
  const [low, high] = o.expectancy_ci ?? [null, null]
  return (
    <div className="space-y-2">
      <RBar label="Net R per trade" value={o.avg_net_r} low={low} high={high} n={o.trades ?? 0} />
      <p className="text-small text-ink-2">
        {`${o.trades ?? 0} trades · win rate ${formatPct(o.win_rate)} · profit factor ${num(o.profit_factor)} · `
          + `max drawdown ${num(o.max_drawdown_r)}R · costs ${num(o.avg_cost_r)}R a trade`}
      </p>
      <dl className="grid gap-x-4 gap-y-1 text-small sm:grid-cols-[9rem_minmax(0,1fr)]">
        {([
          ['Windows', windowsText(run.run.windows)], ['Markets', run.run.markets.join(', ')],
          ['Code', `${run.run.commit?.slice(0, 12) ?? '—'}${run.run.dirty ? ' (dirty)' : ''} · engine ${run.engine?.slice(0, 12) ?? '—'}`],
          ['Costs', `${run.broker_profile ?? '—'} · ${run.costs_from ?? 'unknown'}`],
          ['Study', `${run.run.study ?? '—'} · hold-out from ${run.holdout_start ?? '—'}${run.run.final_validation ? ' · final validation' : ''}`],
          ['Filters', `news ${run.news_filter ?? '—'} · AI modifiers ${run.ai_modifiers ?? '—'}`],
          ['Created', isoDay(run.run.created_at)],
        ] as const).map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-label uppercase text-ink-3">{k}</dt>
            <dd className="font-num text-ink-2">{v}</dd>
          </div>
        ))}
      </dl>
      {run.report
        ? <a href={run.report} target="_blank" rel="noopener noreferrer"
            className="inline-block text-small font-semibold text-ink underline decoration-line-2 underline-offset-2">Open the report</a>
        : <p className="text-small text-ink-3">No report.html: python -m algo_backtester report writes one.</p>}
    </div>
  )
}

function Equity({ run }: { run: RunDetail }) {
  const id = useId()
  const { series, last, drawdown } = useMemo(() => {
    let sum = 0
    let peak = 0
    let deepest = 0
    const points = run.r_series.map((p) => {
      sum += p.r
      peak = Math.max(peak, sum)
      deepest = Math.max(deepest, peak - sum)
      return { time: wallSeconds(p.at), value: sum }
    })
    const lines: LineSeries[] = [{ id: 'equity', tone: 'ink', points }]
    return { series: lines, last: sum, drawdown: deepest }
  }, [run])
  if (!run.r_series.length) return <p className="text-ink-2">No closed trade.</p>
  return (
    <div className="space-y-2">
      <LazyLineChart series={series} label="Equity in R" describedBy={id} format={formatR} />
      <p id={id} className="text-small text-ink-2">
        {`${formatR(last)} over ${run.r_series.length} closed trades; the deepest drawdown ${drawdown.toFixed(2)}R.`}
      </p>
      <Histogram rs={run.r_series.map((p) => p.r)} />
    </div>
  )
}

function Histogram({ rs }: { rs: number[] }) {
  const bins = histogram(rs, 0.5)
  if (!bins.length) return null
  const most = Math.max(...bins.map((b) => b.n))
  const losses = rs.filter((r) => r <= 0).length
  const summary = `R per trade: ${rs.length} trades, ${losses} at or below 0R, ${rs.length - losses} above; `
    + `from ${formatR(Math.min(...rs))} to ${formatR(Math.max(...rs))}.`
  const W = 400
  const H = 100
  const step = W / bins.length
  const zero = bins.findIndex((b) => b.from === 0)
  return (
    <figure className="space-y-1">
      <svg role="img" aria-label={summary} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-28 w-full">
        {bins.map((b, i) => {
          const h = most ? (b.n / most) * (H - 4) : 0
          return <rect key={b.from} x={i * step + 1} width={Math.max(1, step - 2)} y={H - h} height={h}
                       fill={b.from < 0 ? 'var(--short)' : 'var(--long)'} opacity={0.75} />
        })}
        {zero >= 0 && <line x1={zero * step} x2={zero * step} y1={0} y2={H} stroke="var(--ink-3)" strokeDasharray="3 3" />}
      </svg>
      <figcaption className="flex justify-between font-num text-label text-ink-3">
        <span>{formatR(bins[0].from)}</span><span>half-R bins; the dashed line is 0R</span><span>{formatR(bins[bins.length - 1].to)}</span>
      </figcaption>
    </figure>
  )
}

function Breakdown({ name, buckets }: { name: string; buckets: Record<string, RunStats> }) {
  const rows = Object.entries(buckets).map(([bucket, s]) => ({ bucket, s }))
  const columns: Column<(typeof rows)[number]>[] = [
    { key: 'bucket', header: name.replace(/_/g, ' '), sort: (r) => r.bucket, cell: (r) => <span className="font-num">{r.bucket}</span> },
    { key: 'trades', header: 'Trades', align: 'right', sort: (r) => r.s.trades ?? 0, cell: (r) => <span className="font-num">{r.s.trades ?? 0}</span> },
    { key: 'net', header: 'Net R per trade', cell: (r) => (
      <div className="min-w-[14rem]">
        <RBar label={`${r.bucket}: net R per trade`} value={r.s.avg_net_r} low={r.s.expectancy_ci?.[0]} high={r.s.expectancy_ci?.[1]}
              n={r.s.trades ?? 0} />
      </div>
    ) },
  ]
  return <DataTable label={`By ${name.replace(/_/g, ' ')}`} columns={columns} rows={rows} rowKey={(r) => r.bucket} />
}

function chartLink(run: string, t: RunTrade): string {
  const q = new URLSearchParams({ tf: 'M15', at: t.filled_at, run, trade: t.order_id })
  return `/charts/${encodeURIComponent(t.instrument)}?${q.toString()}`
}

function Trades({ id }: { id: string }) {
  const pages = useRunTrades(id)
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = pages
  useEffect(() => {                                       // every page, one after the other: the table holds them all
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])
  const trades = useMemo(() => (pages.data?.pages ?? []).flatMap((p) => (p.state === 'OK' ? p.data?.trades ?? [] : [])),
    [pages.data])
  const total = pages.data?.pages[0]?.data?.total
  const columns: Column<RunTrade>[] = [
    { key: 'filled', header: 'Filled (NY)', sort: (t) => t.filled_at, cell: (t) => <span className="font-num">{formatWall(wallSeconds(t.filled_at))}</span> },
    { key: 'market', header: 'Market', sort: (t) => t.instrument, cell: (t) => <span className="font-num">{t.instrument}</span> },
    { key: 'side', header: 'Side', cell: (t) => t.direction ?? '—' },
    { key: 'grade', header: 'Grade', cell: (t) => t.grade ?? '—' },
    { key: 'kind', header: 'Kind', cell: (t) => t.order_kind ?? '—' },
    { key: 'fill', header: 'Fill', align: 'right', cell: (t) => <span className="font-num">{t.fill == null ? '—' : String(Number(t.fill.toFixed(6)))}</span> },
    { key: 'exit', header: 'Exit', cell: (t) => (t.closed_at ? `${t.exit_reason ?? ''} ${formatWall(wallSeconds(t.closed_at), { date: false })}` : 'open at the end') },
    { key: 'r', header: 'Net R', align: 'right', sort: (t) => t.net_r ?? -Infinity, cell: (t) => <span className="font-num">{formatR(t.net_r)}</span> },
    { key: 'pnl', header: 'P&L', align: 'right', sort: (t) => t.pnl ?? -Infinity, cell: (t) => <span className="font-num">{t.pnl == null ? '—' : formatMoney(t.pnl)}</span> },
    { key: 'chart', header: 'Chart', cell: (t) => (
      <Link href={chartLink(id, t)} aria-label={`Open ${t.order_id} on the chart`}
        className="text-small text-ink underline decoration-line-2 underline-offset-2">chart</Link>
    ) },
  ]
  return (
    <div className="space-y-1">
      <p className="text-small text-ink-2">
        {total === undefined ? 'Reading the journal…' : `${trades.length} of ${total} filled orders`}
        {hasNextPage ? ', reading the rest…' : '.'}
      </p>
      <DataTable label="Trades" columns={columns} rows={trades} rowKey={(t) => t.order_id} loading={pages.isPending} />
    </div>
  )
}

export function Run({ id }: { id: string }) {
  const answer = useRun(id)
  const variant = answer.data?.state === 'OK' ? answer.data.data?.run.variant : undefined
  const dirty = answer.data?.state === 'OK' && answer.data.data?.run.dirty
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-heading font-semibold text-ink">{variant ? `Run · ${variant}` : 'Run'}</h1>
        <span className="font-num text-small text-ink-3">{id.slice(0, 12)}</span>
        {dirty && <Tag tone="warn">DIRTY</Tag>}
      </div>
      <ResearchNav current="runs" />
      <div className="grid items-start gap-3 xl:grid-cols-2">
        <Panel title="Net R per trade" answer={answer}>{(run) => <Overall run={run} />}</Panel>
        <Panel title="Equity in R" answer={answer}>{(run) => <Equity run={run} />}</Panel>
      </div>
      <Panel title="Breakdowns" answer={answer}>
        {(run) => (
          <div className="grid gap-4 lg:grid-cols-2">
            {Object.entries(run.breakdowns).map(([name, buckets]) => <Breakdown key={name} name={name} buckets={buckets} />)}
            {run.windows.length > 0 && (
              <Breakdown name="window" buckets={Object.fromEntries(run.windows.map((w) => [`${isoDay(w.start)} to ${isoDay(w.end)}`, w.overall]))} />
            )}
          </div>
        )}
      </Panel>
      <Panel title="Trades" answer={answer}>{() => <Trades id={id} />}</Panel>
    </div>
  )
}

