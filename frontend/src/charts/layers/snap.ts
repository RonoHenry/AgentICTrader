/**
 * Where an event sits on the chart (frontend-suite Requirement 6.3): on the closed bar that holds it. An event inside
 * the forming bar, or outside the chart, isn't placed: no layer receives the forming bar.
 */
import { wallSeconds } from '../wall'
import type { Candle, ClosedBars } from './types'

const SPAN: Record<string, number> = { M1: 60, M5: 300, M15: 900, H1: 3600, H4: 14_400, D1: 86_400, W1: 5 * 86_400,
                                       MN: 31 * 86_400 }

/** The closed bars' times, and when the last closes: where the forming bar starts, else one bar on. */
export function closedBars(bars: Candle[], forming: Candle | null, tf: string): ClosedBars {
  const times = bars.map((b) => b.time)
  const end = forming ? forming.time : times.length ? times[times.length - 1] + (SPAN[tf] ?? 60) : 0
  return { times, end, tf }
}

/** The start of the closed bar holding wall second `t`; null in the forming bar or off the chart. */
export function snap(t: number, bars: ClosedBars): number | null {
  const { times, end } = bars
  if (!times.length || t < times[0] || t >= end) return null
  let lo = 0
  let hi = times.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (times[mid] <= t) lo = mid
    else hi = mid - 1
  }
  return times[lo]
}

/** An event's ISO time on the chart's axis, snapped; null when it isn't on a closed bar. */
export function place(iso: string | null | undefined, bars: ClosedBars): number | null {
  return iso ? snap(wallSeconds(iso), bars) : null
}
