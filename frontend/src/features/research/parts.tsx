/**
 * Research's shared pieces: R per trade against flat (the CIBar, on a scale around zero, no number under 30 trades),
 * the section's own nav, and dates as the trader reads them.
 */
import Link from 'next/link'

import { CIBar } from '@/ds/CIBar'
import { formatR } from '@/lib/format'
import { cn } from '@/lib/utils'

export const MIN_TRADES = 30
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** An ISO time's UTC date: `1 Jan 2025`. */
export function isoDay(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

export function windowsText(windows: string[][]): string {
  return windows.map(([a, b]) => `${isoDay(a)} to ${isoDay(b)}`).join('; ') || '—'
}

type R = { label: string; value?: number | null; low?: number | null; high?: number | null; n: number; nul?: string }

/** R per trade against `nul` at 0R, with its interval and n; "n too small" under 30 trades. */
export function RBar({ label, value, low, high, n, nul = 'flat' }: R) {
  if (value == null || low == null || high == null) {
    return <p className="text-small text-ink-2">{n < MIN_TRADES ? `n too small (${n} of ${MIN_TRADES})` : 'no interval'}</p>
  }
  const far = Math.max(0.5, Math.abs(low), Math.abs(high)) * 1.2
  return <CIBar label={label} estimate={value} low={low} high={high} n={n} minN={MIN_TRADES} nulls={[{ label: nul, at: 0 }]}
                domain={[-far, far]} format={formatR} />
}

export function ResearchNav({ current }: { current: 'runs' | 'hypotheses' }) {
  const item = (id: 'runs' | 'hypotheses', href: string, text: string) => (
    <Link href={href} aria-current={current === id ? 'page' : undefined}
      className={cn('rounded-ctl border px-2 py-0.5 text-small',
        current === id ? 'border-agent bg-agent-soft text-ink' : 'border-line-2 text-ink-2 hover:text-ink')}>
      {text}
    </Link>
  )
  return (
    <nav aria-label="Research" className="flex gap-1">
      {item('runs', '/research', 'Runs')}
      {item('hypotheses', '/research/hypotheses', 'Hypotheses')}
    </nav>
  )
}
