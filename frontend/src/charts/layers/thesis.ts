/**
 * The thesis layer (frontend-suite Requirement 6.5): each thesis's draw and protected level over its window, and the
 * window shaded in its side's colour.
 */
import type { MachineThesis } from '@/api/client'

import { wallSeconds } from '../wall'
import type { ClosedBars, LayerOutput } from './types'

export function thesisLayer(theses: MachineThesis[], bars: ClosedBars): LayerOutput {
  const out: LayerOutput = { markers: [], lines: [], segments: [], boxes: [] }
  const first = bars.times[0] ?? 0
  for (const th of theses) {
    const from = wallSeconds(th.since)
    const to = wallSeconds(th.until)
    if (!bars.times.length || to < first || from > bars.end) continue
    const bull = th.side === 'BULLISH'
    out.boxes.push({ id: `window-${th.id}`, layer: 'thesis', from, to, low: null, high: null, tone: bull ? 'long' : 'short',
                     label: `${th.side} thesis (${th.source})` })
    out.segments.push({ id: `draw-${th.id}`, layer: 'thesis', from, to, price: th.draw, tone: bull ? 'long' : 'short',
                        style: 'dashed', label: 'draw' })
    out.segments.push({ id: `protected-${th.id}`, layer: 'thesis', from, to, price: th.protected, tone: bull ? 'short' : 'long',
                        style: 'dashed', label: 'protected' })
  }
  return out
}
