/** The risk gate's limits (frontend-suite Requirement 9.5): shown, never edited here. */
import type { Limits } from '@/api/client'

const pct = (v: number) => `${v.toFixed(2)}%`

export function LimitsView({ limits }: { limits: Limits }) {
  return (
    <div className="space-y-2">
      <dl className="grid grid-cols-[10rem_1fr] gap-y-1">
        <dt className="text-ink-2">Daily drawdown</dt><dd className="font-num text-ink">{pct(limits.daily_dd_pct)}</dd>
        <dt className="text-ink-2">Weekly drawdown</dt><dd className="font-num text-ink">{pct(limits.weekly_dd_pct)}</dd>
        <dt className="text-ink-2">Open trades</dt><dd className="font-num text-ink">{limits.max_open_trades} at most</dd>
        <dt className="text-ink-2">Per market</dt><dd className="text-ink">{limits.one_per_market ? 'one per market' : 'no limit'}</dd>
        <dt className="text-ink-2">Risk a trade</dt>
        <dd className="font-num text-ink">{limits.risk_per_trade != null ? pct(limits.risk_per_trade * 100) : '—'}</dd>
      </dl>
      <p className="text-small text-ink-3">Set in the risk gate&apos;s code and the runner&apos;s --risk; the Console doesn&apos;t change them.</p>
    </div>
  )
}
