/**
 * The machine's layer (frontend-suite Requirement 6.5): its moves as markers with their reasons, its intents, fills and
 * exits, and the stop and target of the trade in focus (the deep link's), else the open one, else the last one.
 */
import type { MachineRecords } from '@/api/client'
import { formatR } from '@/lib/format'

import { place } from './snap'
import type { ClosedBars, LayerOutput, Marker, PriceLine } from './types'

const plain = (x: number | null | undefined) => (x === null || x === undefined ? '—' : String(Number(x.toFixed(6))))

export function machineLayer(records: MachineRecords, bars: ClosedBars, { focus }: { focus: string | null }): LayerOutput {
  const markers: Marker[] = []
  const add = (m: Omit<Marker, 'layer' | 'time'>, time: number | null) => {
    if (time !== null) markers.push({ ...m, layer: 'machine', time })
  }
  records.transitions.forEach((t, i) => add({
    id: `move-${i}`, at: t.at, position: 'aboveBar', shape: 'circle', tone: 'agent', text: t.to.replace('_', ' '),
    title: `${t.frm} → ${t.to}: ${t.reason}`, focus: !!focus && t.order_id === focus,
  }, place(t.at, bars)))
  for (const it of records.intents) {
    const long = it.side === 'BULLISH'
    add({ id: `intent-${it.order_id}`, at: it.at, position: long ? 'belowBar' : 'aboveBar', shape: long ? 'arrowUp' : 'arrowDown',
          tone: long ? 'long' : 'short', text: 'intent', price: it.entry, focus: it.order_id === focus,
          title: `intent ${it.kind} ${long ? 'LONG' : 'SHORT'} at ${plain(it.entry)} · stop ${plain(it.stop)} · target ${plain(it.target)}` },
        place(it.at, bars))
  }
  for (const f of records.fills) {
    const filled = f.event === 'FILLED'
    add({ id: `fill-${f.order_id}-${f.event}`, at: f.at, position: 'belowBar', shape: 'circle', tone: filled ? 'ink' : 'ink-3',
          text: filled ? `fill ${plain(f.price)}` : f.event.toLowerCase(), price: f.price, focus: f.order_id === focus,
          title: filled ? `paper filled at ${plain(f.price)}` : `paper order ${f.event.toLowerCase()}` }, place(f.at, bars))
  }
  for (const t of records.trades) {
    const won = (t.net_r ?? 0) > 0
    add({ id: `exit-${t.order_id}`, at: t.closed_at, position: 'aboveBar', shape: 'square', tone: won ? 'long' : 'short',
          text: `exit ${t.reason} ${formatR(t.net_r)}`.replace('−', '-'), price: t.exit, focus: t.order_id === focus,
          title: `paper exit ${t.reason} at ${plain(t.exit)} · ${formatR(t.net_r)}` }, place(t.closed_at, bars))
  }
  markers.sort((a, b) => a.time - b.time)

  // The lines: the trade in focus, else the one still open, else the last.
  const closed = new Set(records.trades.map((t) => t.order_id))
  const open = [...records.intents].reverse().find((i) => !closed.has(i.order_id)
    && records.fills.some((f) => f.order_id === i.order_id && f.event === 'FILLED'))
  const pick = (focus && (records.trades.find((t) => t.order_id === focus) ?? records.intents.find((i) => i.order_id === focus)))
    || open || records.trades[records.trades.length - 1]
  const lines: PriceLine[] = []
  if (pick) {
    const id = pick.order_id
    const short = id.slice(0, 6)                                    // the machine's ids are 16 characters
    const fill = 'fill' in pick ? pick.fill : records.fills.find((f) => f.order_id === id && f.event === 'FILLED')?.price
    const entry = fill ?? ('entry' in pick ? pick.entry : null)
    if (entry !== null && entry !== undefined) lines.push({ id: `entry-${id}`, layer: 'machine', price: entry, tone: 'ink-2', style: 'dotted', title: `Entry ${short}` })
    if (pick.stop !== null && pick.stop !== undefined) lines.push({ id: `stop-${id}`, layer: 'machine', price: pick.stop, tone: 'short', style: 'dashed', title: `Stop ${short}` })
    if (pick.target !== null && pick.target !== undefined) lines.push({ id: `target-${id}`, layer: 'machine', price: pick.target, tone: 'long', style: 'dashed', title: `Target ${short}` })
  }
  return { markers, lines, segments: [], boxes: [] }
}
