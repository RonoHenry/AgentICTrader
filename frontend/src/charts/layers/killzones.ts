/**
 * The killzones (frontend-suite Requirement 6.5), as Noculus shades them (algo_research/replay/static/app.js ZONES):
 * London 02:00-05:00, New York AM 07:00-10:00, New York PM 13:30-16:00 and Asia 20:00-24:00, New York time. On
 * intraday charts only (H1 and below), as in Noculus.
 */
import type { ClosedBars, LayerOutput } from './types'

const DAY = 86_400
export const ZONES: readonly { label: string; from: number; to: number }[] = [
  { label: 'London', from: 120, to: 300 }, { label: 'NY AM', from: 420, to: 600 }, { label: 'NY PM', from: 810, to: 960 },
  { label: 'Asia', from: 1200, to: 1440 },
]
const INTRADAY = new Set(['M1', 'M5', 'M15', 'H1'])

export function killzonesLayer(bars: ClosedBars, tf: string): LayerOutput {
  const out: LayerOutput = { markers: [], lines: [], segments: [], boxes: [] }
  if (!INTRADAY.has(tf) || !bars.times.length) return out
  const first = bars.times[0]
  for (let day = Math.floor(first / DAY) * DAY; day < bars.end; day += DAY) {
    for (const z of ZONES) {
      const from = day + z.from * 60
      const to = day + z.to * 60
      if (to <= first || from >= bars.end) continue
      // only where the market traded: a bar inside the zone
      if (!bars.times.some((t) => t >= from && t < to)) continue
      out.boxes.push({ id: `kz-${z.label}-${day}`, layer: 'killzones', from, to, low: null, high: null, tone: 'kz', label: z.label })
    }
  }
  return out
}
