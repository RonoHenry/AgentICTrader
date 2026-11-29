/**
 * An estimate against its null (frontend-suite Requirements 2.3, 2.4, 2.6): the estimate, its 95% interval and n,
 * with each null drawn on the same scale and said in words. An interval that crosses a null is "no better than"
 * it; only an interval clear of it is above or below. Under the minimum n no number is shown at all.
 */
import { cn } from '@/lib/utils'

export type Null = { label: string; at?: number; band?: readonly [number, number] }
export type Relation = 'above' | 'below' | 'spans'

export function relation(low: number, high: number, nul: Null): Relation {
  const [lo, hi] = nul.band ?? [nul.at ?? 0, nul.at ?? 0]
  if (low > hi) return 'above'
  if (high < lo) return 'below'
  return 'spans'
}

const PHRASE: Record<Relation, string> = { above: 'above', below: 'below', spans: 'no better than' }

/** `35–72%`: the unit written once. */
function range(lo: number, hi: number, format: (v: number) => string): string {
  const a = format(lo)
  const b = format(hi)
  const unit = /[^\d.]*$/.exec(a)?.[0] ?? ''
  return `${unit && b.endsWith(unit) ? a.slice(0, a.length - unit.length) : a}–${b}`
}

type Props = {
  label: string
  estimate: number
  low: number
  high: number
  n: number
  minN: number
  nulls: Null[]
  domain: readonly [number, number]
  format: (v: number) => string
}

const W = 200

export function CIBar({ label, estimate, low, high, n, minN, nulls, domain, format }: Props) {
  if (n < minN) {
    return <p className="text-small text-ink-3">n too small ({n} of {minN})</p>
  }
  const x = (v: number) => Math.max(0, Math.min(W, ((v - domain[0]) / (domain[1] - domain[0])) * W))
  const nullText = (nul: Null) => `${nul.label} ${nul.band ? range(nul.band[0], nul.band[1], format) : format(nul.at ?? 0)}`
  const phrases = nulls.map((nul) => ({ nul, rel: relation(low, high, nul) }))
  const summary = `${label}: ${format(estimate)}, 95% interval ${range(low, high, format)}, n=${n}; `
    + phrases.map(({ nul, rel }) => `${PHRASE[rel]} ${nullText(nul)}`).join('; ')
  return (
    <div className="grid gap-1">
      <svg role="img" aria-label={summary} viewBox={`0 0 ${W} 16`} preserveAspectRatio="none" className="h-4 w-full">
        <line x1={0} x2={W} y1={8} y2={8} stroke="var(--line-2)" strokeWidth={1} />
        {nulls.map((nul) => nul.band
          ? <rect key={nul.label} x={x(nul.band[0])} width={Math.max(1, x(nul.band[1]) - x(nul.band[0]))} y={2} height={12}
                  fill="var(--ink-3)" opacity={0.3} />
          : <line key={nul.label} x1={x(nul.at ?? 0)} x2={x(nul.at ?? 0)} y1={1} y2={15} stroke="var(--ink-3)"
                  strokeDasharray="2 2" strokeWidth={1} />)}
        <line x1={x(low)} x2={x(high)} y1={8} y2={8} stroke="var(--ink-2)" strokeWidth={2} />
        <circle cx={x(estimate)} cy={8} r={3} fill="var(--ink)" />
      </svg>
      <div className="flex flex-wrap items-baseline gap-x-3 text-small">
        <span className="font-num tabular-nums text-ink">{`${format(estimate)} (${range(low, high, format)}, n=${n})`}</span>
        {phrases.map(({ nul, rel }) => (
          <span key={nul.label} className={cn(rel === 'spans' ? 'text-ink-3' : 'text-ink-2')}>{PHRASE[rel]} {nullText(nul)}</span>
        ))}
      </div>
    </div>
  )
}
