/**
 * The chart in one line (frontend-suite Requirement 18.4): its text alternative beside the markers' table. What it
 * shows, from when to when, the last close and where the bars came from, and how many marks of each layer.
 */
import type { Bars } from '@/api/client'
import { formatPrice } from '@/lib/format'

import type { LayerId, Marker } from './layers/types'
import { formatWall } from './wall'

const NAMES: Record<LayerId, string> = { machine: 'machine', thesis: 'thesis', calls: 'calls', killzones: 'killzones',
                                         calendar: 'calendar', broker: 'broker', map: 'map (unvalidated)',
                                         backtest: 'backtest' }

export function chartSummary(bars: Bars, markers: Marker[], digits: number): string {
  const n = bars.bars.length
  if (n === 0) return `${bars.market} ${bars.tf}: no closed candles.`
  const first = bars.bars[0].time
  const last = bars.bars[n - 1]
  const from = bars.source === 'TERMINAL' ? 'from the terminal' : `from the snapshot ${bars.snapshot ?? ''}`.trim()
  const counts = (Object.keys(NAMES) as LayerId[])
    .map((id) => [id, markers.filter((m) => m.layer === id).length] as const).filter(([, k]) => k > 0)
    .map(([id, k]) => `${k} ${NAMES[id]}`)
  const marks = counts.length ? `; marks: ${counts.join(', ')}` : '; no marks'
  const forming = bars.forming ? ', the last one forming' : ''
  return `${bars.market} ${bars.tf}: ${n} closed candles from ${formatWall(first)} to ${formatWall(last.time)} NY${forming}, `
    + `last close ${formatPrice(last.close, digits)}, ${from}${bars.market_open ? '' : ', market closed'}${marks}.`
}
