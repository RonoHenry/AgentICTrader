'use client'
/**
 * Two runs compared (frontend-suite Requirement 13.3): one column each on the same measures, then b's net R per trade
 * less a's with its bootstrap interval against no difference, and what differs between their manifests. Runs on
 * different data are compared, and said to be.
 */
import Link from 'next/link'
import type { ReactNode } from 'react'

import type { RunRow } from '@/api/client'
import { useCompare } from '@/api/queries'
import { Panel } from '@/ds/Panel'
import { Tag } from '@/ds/Tag'
import { formatPct } from '@/lib/format'

import { isoDay, RBar, ResearchNav, windowsText } from './parts'

const SAID: Record<string, string> = {
  variant: 'the variant', git_commit: 'the commit', git_dirty: 'whether it was dirty', engine_code_fingerprint: 'the engine',
  broker_profile: 'the broker profile', instrument_spec_source: 'where the costs came from', study: 'the study',
  holdout_start: 'the hold-out', final_validation: 'final validation', windows: 'the windows', data: 'the data',
  run_config: 'the run settings', strategy_config: 'the strategy settings', instrument_specs: 'the instruments\' costs',
  ai_modifiers: 'the AI modifiers', news_filter: 'the news filter',
}

function Measures({ a, b }: { a: RunRow; b: RunRow }) {
  const rows: [string, (r: RunRow) => ReactNode][] = [
    ['Created', (r) => isoDay(r.created_at)],
    ['Commit', (r) => `${r.commit?.slice(0, 8) ?? '—'}${r.dirty ? ' (dirty)' : ''}`],
    ['Windows', (r) => windowsText(r.windows)],
    ['Markets', (r) => r.markets.join(', ')],
    ['Trades', (r) => r.trades ?? '—'],
    ['Net R per trade', (r) => <RBar label={`${r.variant}: net R per trade`} value={r.net_r} low={r.low} high={r.high} n={r.trades ?? 0} />],
    ['Win rate', (r) => formatPct(r.win_rate)],
    ['Evidence', (r) => r.evidence ?? '—'],
  ]
  return (
    <table aria-label="Two runs" className="w-full border-collapse text-small">
      <thead>
        <tr>
          <th scope="col" className="w-36 border-b border-line px-2 py-1"><span className="sr-only">Measure</span></th>
          {[a, b].map((r) => (
            <th key={r.id} scope="col" className="border-b border-line px-2 py-1 text-left">
              <Link href={`/research/runs/${r.id}`} className="font-semibold text-ink underline decoration-line-2 underline-offset-2">{r.variant}</Link>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, cell]) => (
          <tr key={name} className="border-b border-line">
            <th scope="row" className="px-2 py-1 text-left text-label uppercase text-ink-3">{name}</th>
            <td className="px-2 py-1 align-top font-num text-ink">{cell(a)}</td>
            <td className="px-2 py-1 align-top font-num text-ink">{cell(b)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function Compare({ a, b }: { a: string; b: string }) {
  const answer = useCompare(a, b)
  return (
    <div className="space-y-3">
      <h1 className="text-heading font-semibold text-ink">Two runs compared</h1>
      <ResearchNav current="runs" />
      <Panel title="Two runs" answer={answer}>{(c) => <Measures a={c.a} b={c.b} />}</Panel>
      <Panel title="The difference" answer={answer}>
        {(c) => (
          <div className="space-y-2">
            <p className="text-small text-ink-2">{c.b.variant} less {c.a.variant}, net R per trade, each run resampled on its own.</p>
            <RBar label={`${c.b.variant} less ${c.a.variant}`} value={c.difference} low={c.low} high={c.high}
                  n={Math.min(c.n_a, c.n_b)} nul="no difference" />
            <p className="text-small text-ink-2">
              {c.differs.length ? `What differs: ${c.differs.map((k) => SAID[k] ?? k).join(', ')}.` : 'What differs: nothing in the manifests but the run.'}
            </p>
            {c.note && <p className="flex items-center gap-2 text-small text-ink"><Tag tone="warn">DATA</Tag>{c.note}</p>}
          </div>
        )}
      </Panel>
    </div>
  )
}
