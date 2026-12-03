'use client'
/**
 * Blind practice in Noculus (frontend-suite Requirement 14.1): the reads and the weekly calls made there, each against
 * its null, and Noculus opened in its own tab. Noculus stays the blind tool; the Console only reads what it scored.
 *
 * - **The week:** the next week closing on the call's side, against the markets' drift.
 * - **The race:** the draw reached before the protected swing, against H-AE's matched control.
 * - **The reads:** the draw reached before the invalidation that day, against a driftless path from the same
 *   distances.
 *
 * Noculus judges a call by its excess over its base, with the interval resampling calls. The bar shows the rate
 * itself: that interval moved by the base, against the base. No number below 20 (Requirement 2.4).
 */
import type { NoculusSummary, WeeklyJudge } from '@/api/client'
import { useNoculus } from '@/api/queries'
import { CIBar } from '@/ds/CIBar'
import { Panel } from '@/ds/Panel'
import { formatPct, formatR } from '@/lib/format'

const MIN = 20
const pct = (v: number) => formatPct(v)

function Measure({ title, judge, base }: { title: string; judge: WeeklyJudge; base: string }) {
  const shown = judge.hit != null && judge.base != null && judge.lo != null && judge.hi != null
  return (
    <div className="space-y-1">
      <h3 className="text-small font-semibold text-ink">{title}</h3>
      {shown
        ? <CIBar label={title} estimate={judge.hit!} low={judge.base! + judge.lo!} high={judge.base! + judge.hi!} n={judge.n}
                 minN={MIN} nulls={[{ label: base, at: judge.base! }]} domain={[0, 1]} format={pct} />
        : <p className="text-small text-ink-3">n too small ({judge.n} of {MIN})</p>}
    </div>
  )
}

function Body({ s }: { s: NoculusSummary }) {
  const w = s.weekly
  const r = s.reads
  const left = [w.none ? `${w.none} NONE` : null,
                w.recognised ? `${w.recognised} recognised chart${w.recognised === 1 ? '' : 's'}` : null].filter(Boolean)
  const reads = r.revealed
    ? `${r.days} days started, ${r.revealed} revealed (${r.thesis_days} with a thesis); ${r.trades} trades, ${formatR(r.mean_r)} a trade.`
    : `${r.days} days started, none revealed yet.`
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section aria-label="Weekly blind calls" className="space-y-2">
        <h3 className="text-small font-semibold uppercase text-ink-3">Weekly blind calls</h3>
        <p className="text-small text-ink-2">
          {w.state === 'OK'
            ? `${w.calls} weekly calls of ${w.target}; ${w.sided} with a side${left.length ? `, ${left.join(' and ')} left out` : ''}.`
            : w.note}
        </p>
        <Measure title="The week closing on your side" judge={w.week} base="the drift" />
        <Measure title="The draw reached before the protected swing" judge={w.race} base="the control" />
      </section>
      <section aria-label="Blind replay reads" className="space-y-2">
        <h3 className="text-small font-semibold uppercase text-ink-3">Blind replay reads</h3>
        <p className="text-small text-ink-2">{r.state === 'OK' ? reads : r.note}</p>
        {r.state === 'OK' && r.note && <p className="text-small text-ink-3">{r.note}</p>}
        <Measure title="The draw reached before the invalidation"
                 judge={{ n: r.thesis_days, hit: r.draw_rate, base: r.mean_p_coin,
                          lo: r.draw_low != null && r.mean_p_coin != null ? r.draw_low - r.mean_p_coin : null,
                          hi: r.draw_high != null && r.mean_p_coin != null ? r.draw_high - r.mean_p_coin : null }}
                 base="a driftless path" />
      </section>
    </div>
  )
}

export function Noculus() {
  const answer = useNoculus()
  const url = answer.data?.data?.url
  return (
    <Panel title="Blind practice in Noculus" answer={answer}
      aside={url && (
        <span className="flex gap-3 text-small">
          <a href={url} target="_blank" rel="noopener noreferrer" className="text-ink underline decoration-line-2 underline-offset-2">
            Open Noculus (new tab)
          </a>
          <a href={`${url}/weekly`} target="_blank" rel="noopener noreferrer" className="text-ink underline decoration-line-2 underline-offset-2">
            Open the weekly calls (new tab)
          </a>
        </span>
      )}>
      {(s) => <Body s={s} />}
    </Panel>
  )
}
