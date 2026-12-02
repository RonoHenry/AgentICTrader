/**
 * The map layer (frontend-suite Requirements 8.4, 2.5): AlgoMindDIS's draw and protected level, read at each D1
 * close, and its changes. Unvalidated: every label says so, in the agent's colour, apart from the thesis's long and
 * short.
 *
 * - **A line** holds from the close that read it to the next close that read something else, so it never starts
 *   before the candle it was read from has closed. The last read holds for the day after its close, but not into
 *   the forming bar.
 * - **A change** sits on the candle whose close made it.
 */
import type { DisMap, DisRow } from '@/api/client'

import { snap } from './snap'
import type { ClosedBars, LayerOutput } from './types'

const DAY = 86_400
const TAG = 'unvalidated'

type Run = { from: number; to: number; draw: number | null; protected: number | null }

const key = (r: DisRow) => (r.side ? `${r.side}|${r.draw ?? ''}|${r.protected ?? ''}` : null)

/** The rows as spans of the same side and levels: each from its first close to the next row's that differs. */
function runs(rows: DisRow[], end: number): Run[] {
  const out: Run[] = []
  rows.forEach((r, i) => {
    const k = key(r)
    const next = rows[i + 1]
    if (k === null) return
    if (i > 0 && key(rows[i - 1]) === k) out[out.length - 1].to = next ? next.close : Math.min(r.close + DAY, end)
    else out.push({ from: r.close, to: next ? next.close : Math.min(r.close + DAY, end), draw: r.draw ?? null,
                    protected: r.protected ?? null })
  })
  return out
}

export function mapLayer(map: DisMap, bars: ClosedBars): LayerOutput {
  const out: LayerOutput = { markers: [], lines: [], segments: [], boxes: [] }
  if (!bars.times.length) return out
  const first = bars.times[0]
  runs(map.rows, bars.end).forEach((run, i) => {
    const to = Math.min(run.to, bars.end)
    if (to <= first || run.from >= to) return
    if (run.draw !== null) out.segments.push({ id: `dis-draw-${i}`, layer: 'map', from: run.from, to, price: run.draw,
                                               tone: 'agent', style: 'dashed', label: `DIS draw · ${TAG}` })
    if (run.protected !== null) out.segments.push({ id: `dis-protected-${i}`, layer: 'map', from: run.from, to,
                                                    price: run.protected, tone: 'agent', style: 'dotted',
                                                    label: `DIS protected · ${TAG}` })
  })
  for (const t of map.transitions) {
    const time = snap(t.close - 1, bars)                                  // the candle that closed at that close
    if (time === null) continue
    out.markers.push({ id: `dis-${t.close}`, layer: 'map', time, at: t.close_at, position: 'aboveBar', shape: 'circle',
                       tone: 'agent', text: `DIS ${t.new}`,
                       title: `AlgoMindDIS (${TAG}): ${t.previous} → ${t.new}: ${t.trigger}` })
  }
  return out
}
