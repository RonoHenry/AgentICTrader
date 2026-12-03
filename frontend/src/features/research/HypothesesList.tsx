'use client'
/**
 * The hypotheses (frontend-suite Requirement 13.4), by family: each with its id, title, registration (committed is
 * pre-registered; a draft is marked not pre-registered), created date and file, the statement on open, and its
 * official results from the ledger.
 */
import type { Hypothesis } from '@/api/client'
import { useHypotheses } from '@/api/queries'
import { Panel } from '@/ds/Panel'
import { Tag, type Tone } from '@/ds/Tag'

import { isoDay, ResearchNav } from './parts'

const TONE: Record<Hypothesis['status'], Tone> = {
  'pre-registered': 'agent', 'changed since registered': 'crit', draft: 'warn', unknown: 'muted', unreadable: 'crit',
}
const num = (v: number | null | undefined) => (v == null ? '—' : v.toFixed(2))

function Item({ h }: { h: Hypothesis }) {
  return (
    <li data-id={h.id} className="space-y-1 border-b border-line py-2 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-num font-semibold text-ink">{h.id}</span>
        <span className="text-ink">{h.title ?? '—'}</span>
        <Tag tone={TONE[h.status]}>{h.status}</Tag>
      </div>
      <p className="font-num text-label text-ink-3">{h.created ?? 'no date'} · {h.file}</p>
      {h.note && <p className="text-small text-ink-2">{h.note}</p>}
      {h.statement && (
        <details className="text-small">
          <summary className="cursor-pointer text-ink-2 hover:text-ink">Statement</summary>
          <p className="mt-1 whitespace-pre-line text-ink">{h.statement}</p>
        </details>
      )}
      {h.results.map((r) => (
        <p key={`${r.test}-${r.run_at}`} className="font-num text-small text-ink-2">
          {`${r.test}: ${r.verdict} · ${r.stat_name ?? 'stat'} ${num(r.stat)} (${num(r.stat_lo)}–${num(r.stat_hi)}), n=${r.n_events ?? '—'}`}
          {r.run_at ? ` · ${isoDay(r.run_at)}` : ''}
        </p>
      ))}
    </li>
  )
}

export function HypothesesList() {
  const answer = useHypotheses()
  return (
    <div className="space-y-3">
      <h1 className="text-heading font-semibold text-ink">Research</h1>
      <ResearchNav current="hypotheses" />
      <Panel title="Hypotheses" answer={answer}>
        {(data) => {
          const families = [...new Set(data.hypotheses.map((h) => h.family ?? 'no family'))].sort()
          return (
            <div className="space-y-4">
              <p className="text-small text-ink-2">
                Committing a hypothesis file is its pre-registration. {data.ledger ? `Results from ${data.ledger}.` : 'No official result yet: the ledger is empty.'}
              </p>
              {families.map((family) => (
                <section key={family} aria-label={family} className="space-y-1">
                  <h3 className="text-small font-semibold uppercase text-ink-3">{family}</h3>
                  <ul>{data.hypotheses.filter((h) => (h.family ?? 'no family') === family).map((h) => <Item key={h.file} h={h} />)}</ul>
                </section>
              ))}
            </div>
          )
        }}
      </Panel>
    </div>
  )
}
