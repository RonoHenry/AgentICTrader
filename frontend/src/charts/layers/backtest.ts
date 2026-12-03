/**
 * A backtest trade on the chart (frontend-suite Requirement 6.8): opened from a run's trade, the chart centres on its
 * fill and draws its fill and exit, and its entry, stop and target, all in focus. The trade comes from the run's
 * journal (`GET /api/research/runs/{id}/trades/{order}`), not the live machine's.
 */
import type { RunTrade } from '@/api/client'
import { formatR } from '@/lib/format'

import { place } from './snap'
import type { ClosedBars, LayerOutput, Marker, PriceLine } from './types'

const plain = (x: number | null | undefined) => (x === null || x === undefined ? '—' : String(Number(x.toFixed(6))))

export function backtestLayer(trade: RunTrade, run: string, bars: ClosedBars): LayerOutput {
  const out: LayerOutput = { markers: [], lines: [], segments: [], boxes: [] }
  const long = trade.direction !== 'SHORT'
  const add = (m: Omit<Marker, 'layer' | 'time'>, time: number | null) => {
    if (time !== null) out.markers.push({ ...m, layer: 'backtest', time })
  }
  add({ id: `bt-fill-${trade.order_id}`, at: trade.filled_at, position: long ? 'belowBar' : 'aboveBar',
        shape: long ? 'arrowUp' : 'arrowDown', tone: long ? 'long' : 'short', text: `fill ${plain(trade.fill)}`,
        price: trade.fill, focus: true,
        title: `backtest ${run.slice(0, 6)}: ${trade.order_kind ?? ''} ${long ? 'LONG' : 'SHORT'} filled at ${plain(trade.fill)} `
          + `· stop ${plain(trade.stop)} · target ${plain(trade.target)}`.replace(/ {2,}/g, ' ') },
      place(trade.filled_at, bars))
  if (trade.closed_at) {
    const won = (trade.net_r ?? 0) > 0
    add({ id: `bt-exit-${trade.order_id}`, at: trade.closed_at, position: 'aboveBar', shape: 'square',
          tone: won ? 'long' : 'short', text: `exit ${trade.exit_reason ?? ''} ${formatR(trade.net_r)}`.replace('−', '-'),
          price: trade.exit, focus: true,
          title: `backtest exit ${trade.exit_reason ?? ''} at ${plain(trade.exit)} · ${formatR(trade.net_r)}` },
        place(trade.closed_at, bars))
  }
  const line = (key: string, price: number | null | undefined, tone: PriceLine['tone'], style: PriceLine['style'],
                title: string) => {
    if (price !== null && price !== undefined) out.lines.push({ id: `bt-${key}-${trade.order_id}`, layer: 'backtest', price, tone, style, title })
  }
  line('entry', trade.fill ?? trade.entry, 'ink-2', 'dotted', `Entry ${trade.order_id}`)
  line('stop', trade.stop, 'short', 'dashed', `Stop ${trade.order_id}`)
  line('target', trade.target, 'long', 'dashed', `Target ${trade.order_id}`)
  return out
}
