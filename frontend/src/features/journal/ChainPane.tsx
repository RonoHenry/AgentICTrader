'use client'
/**
 * The chain of the entry picked (frontend-suite Requirement 11.3): thesis → level → hand → order → fill → exit, each
 * step with its New York time and its reason, as far as the chain has gone, and the chart at the entry's time
 * (Requirement 11.4). A control action or a call has no chain.
 */
import Link from 'next/link'

import type { Chain, JournalEntry } from '@/api/client'
import { useChain } from '@/api/queries'
import { Panel } from '@/ds/Panel'
import { KINDS } from '@/ds/Timeline'
import { formatTime } from '@/lib/time'

import { chainQuery, chartHref } from './filters'

const STEPS: Record<Chain['steps'][number]['step'], string> = {
  thesis: 'Thesis', level: 'Level', hand: 'Hand', order: 'Order', fill: 'Fill', exit: 'Exit',
}

function Steps({ chain }: { chain: Chain }) {
  if (chain.steps.length === 0) return <p className="text-ink-2">{chain.note ?? 'No step of this chain is in the journal.'}</p>
  return (
    <div className="space-y-2">
      <ol aria-label="Steps" className="space-y-2 border-l border-line pl-3">
        {chain.steps.map((s) => (
          <li key={s.step} data-step={s.step} className="space-y-0.5">
            <div className="flex items-baseline gap-2">
              <span className="text-label font-semibold uppercase text-ink-3">{STEPS[s.step]}</span>
              <time dateTime={s.at ?? undefined} className="font-num text-small tabular-nums text-ink-3">
                {formatTime(s.at, { seconds: false })}
              </time>
            </div>
            <p className="text-ink">{s.title}</p>
            {s.detail && <p className="font-voice text-small text-ink-2">{s.detail}</p>}
          </li>
        ))}
      </ol>
      <p className="text-small text-ink-2">
        Outcome: <span className="font-num text-ink">{chain.outcome ?? 'not filled'}</span>
      </p>
    </div>
  )
}

export function ChainPane({ entry }: { entry: JournalEntry | null }) {
  const query = entry ? chainQuery(entry) : null
  const chain = useChain(query)
  const href = entry ? chartHref(entry) : null
  const title = entry
    ? `Chain · ${[entry.market, entry.order_id].filter(Boolean).join(' · ') || KINDS[entry.kind].label}`
    : 'Chain'

  let body
  if (!entry) {
    body = <p className="text-ink-2">Pick an entry to see its chain: thesis → level → hand → order → fill → exit.</p>
  } else if (!query) {
    body = <p className="text-ink-2">{`${entry.kind === 'call' ? 'A call' : 'A control action'}: not part of a trade's chain.`}</p>
  } else if (chain.status === 'error') {
    body = <p className="text-crit">The Console API isn&apos;t answering: no chain.</p>
  } else if (!chain.data) {
    body = <p className="text-ink-3" aria-busy="true">Reading the chain…</p>
  } else if (chain.data.state !== 'OK' || !chain.data.data) {
    body = <p className="text-ink-2">{chain.data.error ?? 'No chain.'}</p>
  } else {
    body = <Steps chain={chain.data.data} />
  }

  return (
    <Panel title={title}>
      <div className="space-y-3">
        {body}
        {href && (
          <Link href={href} className="inline-flex rounded-ctl border border-edge px-2 py-1 text-small text-ink hover:bg-panel-2">
            Open on chart
          </Link>
        )}
      </div>
    </Panel>
  )
}

/**
 * The memory (frontend-suite Requirement 15): the past decisions most like this one, once AlgoRAG holds the Thesis
 * Engine's decisions (live-execution part 4). Until then it says it is off. It shows evidence, never a recommendation.
 */
export function MemoryPanel() {
  return (
    <Panel title="Memory">
      <div className="space-y-1">
        <p className="text-ink-2">memory off: AlgoRAG isn&apos;t running (live-execution part 4)</p>
        <p className="text-small text-ink-3">
          When it runs, the past decisions most like this one show here with their similarity, date, market and outcome:
          as evidence, never a recommendation.
        </p>
      </div>
    </Panel>
  )
}
