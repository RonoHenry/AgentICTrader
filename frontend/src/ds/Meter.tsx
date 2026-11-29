/**
 * A value against its limit (frontend-suite Requirement 9.3): drawdown against its stop, open trades against their
 * maximum. Below half it is quiet, past 80% it warns, at the limit it is critical; the value and the limit are
 * always written out beside it.
 */
import { useId } from 'react'

import { cn } from '@/lib/utils'

export type MeterLevel = 'low' | 'mid' | 'high' | 'at_limit'

export function meterLevel(value: number, limit: number): MeterLevel {
  const share = limit > 0 ? value / limit : 1
  if (share >= 1) return 'at_limit'
  if (share > 0.8) return 'high'
  if (share >= 0.5) return 'mid'
  return 'low'
}

const FILL: Record<MeterLevel, string> = { low: 'bg-ink-3', mid: 'bg-ink-2', high: 'bg-warn', at_limit: 'bg-crit' }

export function Meter({ label, value, limit, format }: { label: string; value: number; limit: number; format: (v: number) => string }) {
  const id = useId()
  const level = meterLevel(value, limit)
  const text = `${format(value)} of ${format(limit)}`
  return (
    <div className="grid gap-1">
      <div className="flex items-baseline justify-between gap-2 text-small">
        <span id={id} className="text-ink-2">{label}</span>
        <span className={cn('font-num tabular-nums', level === 'at_limit' ? 'text-crit' : level === 'high' ? 'text-warn' : 'text-ink')}>
          {text}
        </span>
      </div>
      <div role="meter" aria-labelledby={id} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={value}
        aria-valuetext={text} data-level={level} className="h-1.5 overflow-hidden rounded-full bg-panel-3">
        <div className={cn('h-full rounded-full', FILL[level])} style={{ width: `${Math.min(100, (value / (limit || 1)) * 100)}%` }} />
      </div>
    </div>
  )
}
