/**
 * The broker's layer (frontend-suite Requirement 6.5): the MT5 fills and closes beside the paper ones. A close is
 * marked at its exit with its R once the ledger records them (task 497); without them, at its time, saying why.
 */
import type { BrokerTrade } from '@/api/client'
import { formatR } from '@/lib/format'

import { place } from './snap'
import type { ClosedBars, LayerOutput, Marker } from './types'

/** A price without float noise: 2690.4, not 2690.4000000001. */
const plain = (x: number | null | undefined) => (x === null || x === undefined ? '—' : String(Number(x.toFixed(6))))

export function brokerLayer(trades: BrokerTrade[], market: string, bars: ClosedBars): LayerOutput {
  const markers: Marker[] = []
  for (const t of trades.filter((x) => x.market === market)) {
    const tickets = `ticket${t.tickets.length > 1 ? 's' : ''} ${t.tickets.join(', ')}`
    const filled = place(t.filled_at, bars)
    if (filled !== null && t.filled_at) {
      markers.push({ id: `mt5-fill-${t.trade_id}`, layer: 'broker', time: filled, at: t.filled_at, position: 'belowBar',
                     shape: 'circle', tone: 'ink', text: `MT5 fill ${plain(t.fill)}`, price: t.fill,
                     title: `MT5 ${t.direction} filled at ${plain(t.fill)}, ${tickets} (order ${t.order_id ?? '—'})` })
    }
    const closed = place(t.closed_at, bars)
    if (closed !== null && t.closed_at) {
      const priced = t.exit !== null && t.exit !== undefined
      markers.push({ id: `mt5-close-${t.trade_id}`, layer: 'broker', time: closed, at: t.closed_at, position: 'aboveBar',
                     shape: 'square', tone: 'ink', text: priced ? `MT5 close ${plain(t.exit)}` : 'MT5 close',
                     price: priced ? t.exit : null,
                     title: priced
                       ? `MT5 closed (${t.exit_reason ?? 'closed'}) at ${plain(t.exit)}`
                         + `${t.result_r != null ? ` · ${formatR(t.result_r).replace('−', '-')}` : ''}, ${tickets}`
                       : `MT5 closed (${t.exit_reason ?? 'closed'}), ${tickets}${t.result_note ? `: ${t.result_note}` : ''}` })
    }
  }
  return { markers: markers.sort((a, b) => a.time - b.time), lines: [], segments: [], boxes: [] }
}
