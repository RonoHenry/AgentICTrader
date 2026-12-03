/**
 * What a layer gives the chart (frontend-suite design.md "Charts"): markers on bars, price lines across the chart,
 * segments (a price over a span of time) and boxes (a span of time, and a price band or the full height). Times are
 * the chart's axis: New York wall seconds. Colours are token names, which the chart resolves in its style.
 */
export type LayerId = 'machine' | 'thesis' | 'calls' | 'killzones' | 'calendar' | 'broker' | 'map' | 'backtest'
export const LAYERS: readonly { id: LayerId; label: string; on: boolean }[] = [
  { id: 'machine', label: 'Machine', on: true }, { id: 'thesis', label: 'Thesis', on: true },
  { id: 'calls', label: 'Your calls', on: true }, { id: 'killzones', label: 'Killzones', on: true },
  { id: 'calendar', label: 'Calendar', on: false }, { id: 'broker', label: 'Broker', on: true },
  { id: 'map', label: 'Map', on: false },                          // AlgoMindDIS, unvalidated: off until asked
  { id: 'backtest', label: 'Backtest trade', on: true },           // only with a backtest trade's link
]

export type Tone = 'long' | 'short' | 'agent' | 'warn' | 'crit' | 'ink' | 'ink-2' | 'ink-3' | 'kz'
export type Style = 'solid' | 'dashed' | 'dotted'

export type Marker = {
  id: string
  layer: LayerId
  time: number                     // the bar it sits on
  at: string                       // when it happened (ISO, UTC)
  position: 'aboveBar' | 'belowBar' | 'inBar'
  shape: 'arrowUp' | 'arrowDown' | 'circle' | 'square'
  tone: Tone
  text: string
  title: string                    // the reason, shown at the crosshair and in the table
  price?: number | null
  focus?: boolean                  // the deep link's trade
}
export type PriceLine = { id: string; layer: LayerId; price: number; tone: Tone; style: Style; title: string }
export type Segment = { id: string; layer: LayerId; from: number; to: number; price: number; tone: Tone; style: Style;
                        label?: string }
export type Box = { id: string; layer: LayerId; from: number; to: number; low: number | null; high: number | null;
                    tone: Tone; label?: string }

export type LayerOutput = { markers: Marker[]; lines: PriceLine[]; segments: Segment[]; boxes: Box[] }
export const EMPTY: LayerOutput = { markers: [], lines: [], segments: [], boxes: [] }

export type Candle = { time: number; open: number; high: number; low: number; close: number }

/** The closed bars a layer may read: their times, and when the last of them closes. The forming bar isn't here. */
export type ClosedBars = { times: number[]; end: number; tf: string }
