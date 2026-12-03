'use client'
/**
 * The backtest runs (frontend-suite Requirement 13.1): newest first, each with its variant, windows, markets, trades,
 * net R per trade against flat with its interval, the commit and whether it was dirty, and its report. Two picked are
 * compared side by side (13.3). Nothing here starts a backtest (13.5).
 */
import Link from 'next/link'
import { useState } from 'react'

import type { RunRow } from '@/api/client'
import { useRuns } from '@/api/queries'
import { type Column, DataTable } from '@/ds/DataTable'
import { Panel } from '@/ds/Panel'
import { Tag } from '@/ds/Tag'

import { isoDay, RBar, ResearchNav, windowsText } from './parts'

export function Runs() {
  const answer = useRuns()
  const [picked, setPicked] = useState<string[]>([])
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(-2)))

  const columns: Column<RunRow>[] = [
    { key: 'pick', header: 'Compare', cell: (r) => (
      <input type="checkbox" checked={picked.includes(r.id)} onChange={() => toggle(r.id)}
        aria-label={`Compare ${r.variant} (${r.id.slice(0, 8)})`} />
    ) },
    { key: 'variant', header: 'Variant', sort: (r) => r.variant, cell: (r) => (
      <span className="flex flex-col">
        <Link href={`/research/runs/${r.id}`} className="font-semibold text-ink underline decoration-line-2 underline-offset-2 hover:decoration-ink">
          {r.variant}
        </Link>
        <span className="font-num text-label text-ink-3">{r.id.slice(0, 12)}{r.study ? ` · ${r.study}` : ''}</span>
      </span>
    ) },
    { key: 'created', header: 'Created', sort: (r) => r.created_at ?? '', cell: (r) => <span className="font-num">{isoDay(r.created_at)}</span> },
    { key: 'windows', header: 'Windows', cell: (r) => <span className="text-small">{windowsText(r.windows)}</span> },
    { key: 'markets', header: 'Markets', cell: (r) => <span className="text-small">{r.markets.join(', ') || '—'}</span> },
    { key: 'trades', header: 'Trades', align: 'right', sort: (r) => r.trades ?? -1, cell: (r) => <span className="font-num">{r.trades ?? '—'}</span> },
    { key: 'net', header: 'Net R per trade', sort: (r) => r.net_r ?? -Infinity, cell: (r) => (
      <div className="min-w-[16rem]">
        {r.state === 'OK'
          ? <RBar label={`${r.variant}: net R per trade`} value={r.net_r} low={r.low} high={r.high} n={r.trades ?? 0} />
          : <p className="text-small text-ink-2">{r.note}</p>}
      </div>
    ) },
    { key: 'commit', header: 'Commit', cell: (r) => (
      <span className="inline-flex items-center gap-1 font-num text-small">
        {r.commit?.slice(0, 8) ?? '—'}{r.dirty && <Tag tone="warn">DIRTY</Tag>}
      </span>
    ) },
    { key: 'report', header: 'Report', cell: (r) => (r.report
      ? <a href={`/api/research/runs/${r.id}/report.html`} target="_blank" rel="noopener noreferrer"
          className="text-small text-ink underline decoration-line-2 underline-offset-2">report</a>
      : <span className="text-ink-3">—</span>) },
  ]

  return (
    <div className="space-y-3">
      <h1 className="text-heading font-semibold text-ink">Research</h1>
      <ResearchNav current="runs" />
      <Panel title="Backtest runs" answer={answer}>
        {(rows) => (
          <div className="space-y-2">
            <p className="text-small text-ink-2">
              {picked.length === 2
                ? <Link href={`/research/compare?a=${picked[0]}&b=${picked[1]}`}
                    className="font-semibold text-ink underline decoration-line-2 underline-offset-2">Compare the two runs</Link>
                : 'Pick two runs to compare them.'}
              {' '}A run is started from the terminal (python -m algo_backtester run), one at a time.
            </p>
            <DataTable label="Backtest runs" columns={columns} rows={rows} rowKey={(r) => r.id} />
          </div>
        )}
      </Panel>
    </div>
  )
}
