/** Your calls (frontend-suite Requirement 6.5): each week's call, its draw and protected level over its week, in ink. */
import type { CallWeek } from '@/api/client'

import { wallSeconds } from '../wall'
import type { ClosedBars, LayerOutput } from './types'

export function callsLayer(calls: CallWeek[], bars: ClosedBars): LayerOutput {
  const out: LayerOutput = { markers: [], lines: [], segments: [], boxes: [] }
  const first = bars.times[0] ?? 0
  for (const c of calls) {
    const from = wallSeconds(c.since)
    const to = wallSeconds(c.closes)
    if (!bars.times.length || to < first || from > bars.end) continue
    if (c.draw !== null && c.draw !== undefined) {
      out.segments.push({ id: `call-draw-${c.week}`, layer: 'calls', from, to, price: c.draw, tone: 'ink', style: 'dashed', label: 'your draw' })
    }
    if (c.protected !== null && c.protected !== undefined) {
      out.segments.push({ id: `call-protected-${c.week}`, layer: 'calls', from, to, price: c.protected, tone: 'ink', style: 'dashed',
                          label: 'your protected' })
    }
  }
  return out
}
