// @vitest-environment node
/**
 * The chart's layers as pure functions (frontend-suite task 486, Requirements 6.3, 6.5): each from its fixture to the
 * expected markers, lines, segments and boxes, on the chart's axis (New York wall seconds). No layer receives the
 * forming bar: an event inside it is not drawn.
 */
import { describe, expect, it } from 'vitest'

import { okDis, RUN_TRADE } from '@/test/fixtures'

import { wallSeconds } from '../wall'
import { backtestLayer } from './backtest'
import { brokerLayer } from './broker'
import { calendarLayer } from './calendar'
import { callsLayer } from './calls'
import { combine } from './index'
import { killzonesLayer } from './killzones'
import { machineLayer } from './machine'
import { mapLayer } from './map'
import { closedBars, snap } from './snap'
import { thesisLayer } from './thesis'
import type { ClosedBars } from './types'

const W = (ny: string) => Date.UTC(+ny.slice(0, 4), +ny.slice(5, 7) - 1, +ny.slice(8, 10), +ny.slice(11, 13), +ny.slice(14, 16)) / 1000

/** M15 bars from Tue 1 Dec 2026 07:00 to 09:45 New York, the 10:00 bar forming. */
const times = Array.from({ length: 12 }, (_, i) => W('2026-12-01 07:00') + i * 900)
const BARS: ClosedBars = closedBars(times.map((time) => ({ time, open: 1, high: 2, low: 0.5, close: 1.5 })),
  { time: W('2026-12-01 10:00'), open: 1, high: 2, low: 0.5, close: 1.5 }, 'M15')

const RECORDS = {
  market: 'XAUUSD',
  theses: [{ id: 'th1', side: 'BULLISH', draw: 2712.4, protected: 2655, since: '2026-11-29T22:00:00Z',
             until: '2026-12-04T22:00:00Z', source: 'CALL', note: '' }],
  transitions: [
    { at: '2026-12-01T12:15:00Z', frm: 'THESIS', to: 'AT_LEVEL', reason: 'price reached the H1 FVG', thesis_id: 'th1',
      level_id: 'lv1', order_id: null },
    { at: '2026-12-01T13:25:00Z', frm: 'AT_LEVEL', to: 'ARMED', reason: 'M5 swept the Asia low', thesis_id: 'th1',
      level_id: 'lv1', order_id: null },
    { at: '2026-12-01T15:05:00Z', frm: 'ARMED', to: 'IN_TRADE', reason: 'in the forming bar', thesis_id: 'th1',
      level_id: 'lv1', order_id: 'o2' },
  ],
  levels: [{ id: 'lv1', tf: 'H1', kind: 'FVG', side: 'BULLISH', low: 2684, high: 2688.5, at: '2026-12-01T12:15:00Z' }],
  intents: [{ order_id: 'o1', thesis_id: 'th1', at: '2026-12-01T13:34:00Z', side: 'BULLISH', kind: 'MARKET', entry: 2690,
              stop: 2680, target: 2712 }],
  fills: [{ order_id: 'o1', at: '2026-12-01T13:35:00Z', event: 'FILLED', price: 2690.1 }],
  trades: [{ order_id: 'o1', thesis_id: 'th1', direction: 'LONG', fill: 2690.1, stop: 2680, target: 2712, exit: 2712,
             reason: 'TP', net_r: 2.1, filled_at: '2026-12-01T13:35:00Z', closed_at: '2026-12-01T14:40:00Z' }],
}

describe('the axis', () => {
  it('is New York wall-clock seconds, as the API sends the bars', () => {
    expect(wallSeconds('2026-12-01T14:05:00Z')).toBe(W('2026-12-01 09:05'))          // EST: UTC-5
    expect(wallSeconds('2026-07-01T14:05:00Z')).toBe(W('2026-07-01 10:05'))          // EDT: UTC-4
  })

  it('places an event on the closed bar that holds it, and never on the forming one', () => {
    expect(snap(W('2026-12-01 08:34'), BARS)).toBe(W('2026-12-01 08:30'))
    expect(snap(W('2026-12-01 09:59'), BARS)).toBe(W('2026-12-01 09:45'))
    expect(snap(W('2026-12-01 10:05'), BARS)).toBeNull()                              // inside the forming bar
    expect(snap(W('2026-12-01 06:00'), BARS)).toBeNull()                              // before the chart
    expect(BARS.end).toBe(W('2026-12-01 10:00'))
  })
})

describe('the machine', () => {
  const out = machineLayer(RECORDS, BARS, { focus: null })
  it('marks each move with its reason, each intent, fill and exit', () => {
    expect(out.markers.map((m) => [m.time, m.text])).toEqual([
      [W('2026-12-01 07:15'), 'AT LEVEL'], [W('2026-12-01 08:15'), 'ARMED'], [W('2026-12-01 08:30'), 'intent'],
      [W('2026-12-01 08:30'), 'fill 2690.1'], [W('2026-12-01 09:30'), 'exit TP +2.10R'],
    ])
    expect(out.markers[1].title).toBe('AT_LEVEL → ARMED: M5 swept the Asia low')
    expect(out.markers[2]).toMatchObject({ shape: 'arrowUp', position: 'belowBar', tone: 'long' })
    expect(out.markers.every((m) => m.layer === 'machine')).toBe(true)
  })

  it('leaves out what falls in the forming bar', () => {
    expect(out.markers.some((m) => m.title.includes('in the forming bar'))).toBe(false)
  })

  it("names a line by its order's first six characters, not the whole id", () => {
    const long = { ...RECORDS, intents: [{ ...RECORDS.intents[0], order_id: '751eb8f6cf18a86d' }],
                   fills: [{ ...RECORDS.fills[0], order_id: '751eb8f6cf18a86d' }], trades: [] }
    expect(machineLayer(long, BARS, { focus: null }).lines.map((l) => l.title)).toEqual(['Entry 751eb8', 'Stop 751eb8', 'Target 751eb8'])
  })

  it('draws the stop and the target of the trade in focus, else of the last one', () => {
    expect(out.lines.map((l) => [l.price, l.title, l.tone, l.style])).toEqual([
      [2690.1, 'Entry o1', 'ink-2', 'dotted'], [2680, 'Stop o1', 'short', 'dashed'], [2712, 'Target o1', 'long', 'dashed']])
    const focused = machineLayer(RECORDS, BARS, { focus: 'o1' })
    expect(focused.markers.filter((m) => m.focus).map((m) => m.text)).toEqual(['intent', 'fill 2690.1', 'exit TP +2.10R'])
  })
})

describe('the thesis', () => {
  it('draws the draw and the protected level over its window, and shades the window', () => {
    const out = thesisLayer(RECORDS.theses, BARS)
    expect(out.segments.map((s) => [s.price, s.tone, s.style, s.label])).toEqual([
      [2712.4, 'long', 'dashed', 'draw'], [2655, 'short', 'dashed', 'protected']])
    expect(out.segments[0]).toMatchObject({ from: W('2026-11-29 17:00'), to: W('2026-12-04 17:00') })
    expect(out.boxes).toEqual([expect.objectContaining({ from: W('2026-11-29 17:00'), to: W('2026-12-04 17:00'),
                                                         low: null, high: null, tone: 'long' })])
  })
})

describe('your calls', () => {
  it('draws each call\'s lines over its week, in ink', () => {
    const out = callsLayer([{ market: 'XAUUSD', week: '2026-11-30', side: 'BEARISH', draw: 2600, protected: 2750,
                              since: '2026-11-29T22:00:00Z', closes: '2026-12-04T22:00:00Z' }], BARS)
    expect(out.segments.map((s) => [s.price, s.tone, s.label, s.from, s.to])).toEqual([
      [2600, 'ink', 'your draw', W('2026-11-29 17:00'), W('2026-12-04 17:00')],
      [2750, 'ink', 'your protected', W('2026-11-29 17:00'), W('2026-12-04 17:00')]])
  })
})

describe('the killzones', () => {
  it('shades London, New York AM and PM and Asia, as Noculus does, on intraday charts only', () => {
    const bars = closedBars(Array.from({ length: 96 }, (_, i) => ({ time: W('2026-12-01 00:00') + i * 900, open: 1,
                                                                    high: 1, low: 1, close: 1 })), null, 'M15')
    const out = killzonesLayer(bars, 'M15')
    expect(out.boxes.map((b) => [b.label, b.from, b.to])).toEqual([
      ['London', W('2026-12-01 02:00'), W('2026-12-01 05:00')],
      ['NY AM', W('2026-12-01 07:00'), W('2026-12-01 10:00')],
      ['NY PM', W('2026-12-01 13:30'), W('2026-12-01 16:00')],
      ['Asia', W('2026-12-01 20:00'), W('2026-12-02 00:00')],
    ])
    expect(killzonesLayer(bars, 'H4').boxes).toEqual([])
  })
})

describe('the calendar and the broker', () => {
  it('marks each release at its time', () => {
    const out = calendarLayer([{ at: '2026-12-01T13:30:00Z', currency: 'USD', country: 'US', event: 'CPI m/m',
                                 importance: 'HIGH', actual: null, forecast: 0.3, previous: 0.2, markets: ['XAUUSD'] }], BARS)
    expect(out.markers).toEqual([expect.objectContaining({ time: W('2026-12-01 08:30'), text: 'USD', tone: 'warn',
                                                            title: 'USD CPI m/m (forecast 0.3, previous 0.2)' })])
  })

  it('marks the broker\'s fills and closes beside the paper ones', () => {
    const out = brokerLayer([{ trade_id: '555', order_id: 'o1', market: 'XAUUSD', direction: 'LONG', kind: 'MARKET',
      tickets: ['555'], split: false, entry: null, stop: 2680, target: 2712, lots: 0.1, status: 'CLOSED',
      placed_at: '2026-12-01T13:35:00Z', filled_at: '2026-12-01T13:35:10Z', closed_at: '2026-12-01T14:41:00Z',
      fill: 2690.4000001, exit_reason: 'CLOSED', break_even: null, result_r: null, result_money: null, result_note: null,
      diverged: [] }], 'XAUUSD', BARS)
    expect(out.markers.map((m) => [m.time, m.text, m.tone])).toEqual([
      [W('2026-12-01 08:30'), 'MT5 fill 2690.4', 'ink'], [W('2026-12-01 09:30'), 'MT5 close', 'ink']])
  })
})

describe('the map', () => {
  const MAP = okDis.data!

  it("draws AlgoMindDIS's draw and protected level from the close that read them, marked unvalidated", () => {
    const out = mapLayer(MAP, BARS)
    expect(out.segments.map((s) => [s.price, s.label, s.tone, s.style, s.from, s.to])).toEqual([
      [2712.4, 'DIS draw · unvalidated', 'agent', 'dashed', W('2026-11-25 17:00'), W('2026-12-01 10:00')],
      [2655, 'DIS protected · unvalidated', 'agent', 'dotted', W('2026-11-25 17:00'), W('2026-12-01 10:00')]])
    expect(out.segments.every((s) => s.layer === 'map')).toBe(true)
    expect(out.markers).toEqual([])                                                   // its changes are before this chart
  })

  it('marks each change on the D1 candle whose close made it, and ends the lines where the levels move', () => {
    const days = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-29'].map((d) => W(`${d} 17:00`))
    const d1 = closedBars(days.map((time) => ({ time, open: 1, high: 2, low: 0.5, close: 1.5 })),
      { time: W('2026-11-30 17:00'), open: 1, high: 2, low: 0.5, close: 1.5 }, 'D1')          // Tue 1 Dec's candle forming
    const moved = { ...MAP, rows: MAP.rows.map((r, i) => (i === 4 ? { ...r, draw: 2720 } : r)) }
    const out = mapLayer(moved, d1)
    expect(out.markers.map((m) => [m.time, m.text, m.title, m.at])).toEqual([
      [W('2026-11-24 17:00'), 'DIS BULLISH', 'AlgoMindDIS (unvalidated): UNDETERMINED → BULLISH: established: 0.53 vs 0.26',
       '2026-11-25T22:00:00Z'],
      [W('2026-11-29 17:00'), 'DIS TRANSITIONAL',
       'AlgoMindDIS (unvalidated): BULLISH → TRANSITIONAL: the D1 structure broke bearish', '2026-11-30T22:00:00Z'],
    ])
    expect(out.markers[0]).toMatchObject({ layer: 'map', tone: 'agent', shape: 'circle', position: 'aboveBar' })
    // The 25th's levels hold to the 30th's close, where the draw moved; the 30th's read is for the forming candle.
    expect(out.segments.map((s) => [s.price, s.from, s.to])).toEqual([
      [2712.4, W('2026-11-25 17:00'), W('2026-11-30 17:00')], [2655, W('2026-11-25 17:00'), W('2026-11-30 17:00')]])
  })

  it('draws nothing when no side was read', () => {
    const none = { ...MAP, rows: MAP.rows.map((r) => ({ ...r, side: null, draw: null, protected: null })), transitions: [] }
    expect(mapLayer(none, BARS)).toEqual({ markers: [], lines: [], segments: [], boxes: [] })
  })
})

describe("the broker's close, once the ledger records its exit (task 497)", () => {
  it('marks where it closed and its R; without an exit, why not', () => {
    const base = { trade_id: '555', order_id: 'o1', market: 'XAUUSD', direction: 'LONG', kind: 'MARKET', tickets: ['555'],
      split: false, entry: null, stop: 2680, target: 2712, lots: 0.1, status: 'CLOSED', placed_at: '2026-12-01T13:35:00Z',
      filled_at: '2026-12-01T13:35:10Z', closed_at: '2026-12-01T14:41:00Z', fill: 2690.4, exit_reason: 'CLOSED',
      break_even: null, diverged: [] }
    const priced = brokerLayer([{ ...base, exit: 2712, result_r: 2.077, result_money: 207.7, result_note: null }], 'XAUUSD', BARS)
    expect(priced.markers.map((m) => [m.text, m.price, m.title]).at(-1)).toEqual(
      ['MT5 close 2712', 2712, 'MT5 closed (CLOSED) at 2712 · +2.08R, ticket 555'])
    const unpriced = brokerLayer([{ ...base, exit: null, result_r: null, result_money: null,
      result_note: 'the terminal gave no closing deal for ticket 555' }], 'XAUUSD', BARS)
    expect(unpriced.markers.map((m) => [m.text, m.title]).at(-1)).toEqual(
      ['MT5 close', 'MT5 closed (CLOSED), ticket 555: the terminal gave no closing deal for ticket 555'])
  })
})

describe('a backtest trade', () => {
  it('marks its fill and its exit, and draws its entry, stop and target, all in focus', () => {
    const out = backtestLayer(RUN_TRADE, 'aaaaaaaaaaaa', BARS)                      // filled 08:35, closed 08:55 New York
    expect(out.markers.map((m) => [m.time, m.text, m.tone, m.shape, m.position, m.focus])).toEqual([
      [W('2026-12-01 08:30'), 'fill 2684.2', 'long', 'arrowUp', 'belowBar', true],
      [W('2026-12-01 08:45'), 'exit TP +2.96R', 'long', 'square', 'aboveBar', true]])
    expect(out.markers[0].title).toBe('backtest aaaaaa: LIMIT LONG filled at 2684.2 · stop 2679 · target 2699')
    expect(out.lines.map((l) => [l.price, l.title, l.tone, l.style])).toEqual([
      [2684.2, 'Entry sim-000002', 'ink-2', 'dotted'], [2679, 'Stop sim-000002', 'short', 'dashed'],
      [2699, 'Target sim-000002', 'long', 'dashed']])
    expect([...out.markers, ...out.lines].every((x) => x.layer === 'backtest')).toBe(true)
  })

  it('a short points down, a loss is short-toned, and a trade open at the end has no exit', () => {
    const short = backtestLayer({ ...RUN_TRADE, direction: 'SHORT', net_r: -1.04, exit_reason: 'SL' }, 'run', BARS)
    expect(short.markers.map((m) => [m.shape, m.position, m.tone])).toEqual([['arrowDown', 'aboveBar', 'short'],
                                                                           ['square', 'aboveBar', 'short']])
    const open = backtestLayer({ ...RUN_TRADE, closed_at: null, exit: null, net_r: null, exit_reason: null }, 'run', BARS)
    expect(open.markers.map((m) => m.text)).toEqual(['fill 2684.2'])
  })
})

describe('the layers together', () => {
  it('keep only the layers switched on, markers in time order', () => {
    const all = combine({ machine: machineLayer(RECORDS, BARS, { focus: null }), thesis: thesisLayer(RECORDS.theses, BARS),
                          killzones: killzonesLayer(BARS, 'M15') }, { machine: true, thesis: false, killzones: true })
    expect(all.segments).toEqual([])
    expect(all.markers.map((m) => m.time)).toEqual([...all.markers.map((m) => m.time)].sort((a, b) => a - b))
    expect(all.boxes.every((b) => b.layer === 'killzones')).toBe(true)
  })
})
