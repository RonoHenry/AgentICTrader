/**
 * The Journal's e2e fixtures (frontend-suite task 480): one XAUUSD trade from thesis to exit in the machine's journal,
 * the bridge's SENT and the ledger's open trade, written into the fixture root as the runner's writers shape them.
 */
import { rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export const ROOT = path.resolve(__dirname, '..', '.e2e-root', 'data')
export const JOURNAL = path.join(ROOT, 'research', 'thesis_engine', 'live', 'XAUUSD.jsonl')
export const BRIDGE = path.join(ROOT, 'live', 'te_bridge.json')
export const LEDGER = path.join(ROOT, 'live', 'te_mt5_ledger.json')

/** The engine's nanoseconds, as JSON digits (whole seconds, exactly). */
export const ns = (iso: string) => (BigInt(Date.parse(iso)) * BigInt(1_000_000)).toString()
export const TH = 'th-e2e'

/** A record in the shape `thesis_engine.replay.Journal` writes it (the API's tests pin that shape to the writer). */
export function rec(kind: string, fields: Record<string, unknown>, times: Record<string, string> = {}): string {
  const body = JSON.stringify({ ...fields, record: kind })
  const stamped = Object.entries(times).map(([k, iso]) => `"${k}": ${ns(iso)}`).join(', ')
  return stamped ? `${body.slice(0, -1)}, ${stamped}}` : body
}

export function writeFixtures() {
  const move = (t: string, frm: string, to: string, reason: string, extra: Record<string, unknown> = {}) =>
    rec('transition', { market: 'XAUUSD', frm, to, reason, frame: 'M1', thesis_id: TH, level_id: 'lv1', pool: null,
                        order_id: null, ...extra }, { t })
  const lines = [
    rec('thesis', { market: 'XAUUSD', side: 'BULLISH', draw: 2712.0, protected: 2670.0, source: 'CALL', note: 'e2e call',
                    until_reason: 'EXPIRED', id: TH }, { since: '2026-11-30T22:00:00Z', until: '2026-12-04T22:00:00Z' }),
    move('2026-12-01T13:00:00Z', 'FLAT', 'THESIS', 'your call: bullish, draw 2712', { level_id: null }),
    move('2026-12-01T13:15:00Z', 'THESIS', 'AT_LEVEL', 'price reached the H1 FVG'),
    rec('note', { array_id: 'lv1', tf: 'H1', kind: 'FVG', side: 'BULLISH', low: 2684.0, high: 2688.5, score: 3, note: 'level',
                  market: 'XAUUSD' }, { t: '2026-12-01T13:15:00Z' }),
    rec('note', { pool: 'the Asia low', price: 2685.2, level_id: 'lv1', note: 'sweep', market: 'XAUUSD' },
        { t: '2026-12-01T13:25:00Z' }),
    move('2026-12-01T13:25:00Z', 'AT_LEVEL', 'ARMED', 'M5 swept the Asia low: waiting for the M1 CISD'),
    rec('intent', { market: 'XAUUSD', thesis_id: TH, level_id: 'lv1', side: 'BULLISH', kind: 'MARKET', entry: 2690.0,
                    stop: 2680.0, target: 2712.0, order_id: 'o1' }, { at: '2026-12-01T13:34:00Z' }),
    move('2026-12-01T13:34:00Z', 'ARMED', 'IN_TRADE', 'M1 CISD: a market order', { order_id: 'o1' }),
    rec('fill', { order_id: 'o1', event: 'FILLED', price: 2690.1 }, { t: '2026-12-01T13:35:00Z' }),
    rec('trade', { order_id: 'o1', thesis_id: TH, direction: 'LONG', fill: 2690.1, stop: 2680.0, target: 2712.0,
                   exit: 2712.0, reason: 'TP', net_r: 2.1, risk: 10.1, risk_spreads: 40.0 },
        { placed_at: '2026-12-01T13:34:00Z', filled_at: '2026-12-01T13:35:00Z', closed_at: '2026-12-01T14:00:00Z' }),
    move('2026-12-01T14:00:00Z', 'IN_TRADE', 'SPENT', 'the draw traded at 2712 (+2.10R)'),
  ]
  writeFileSync(JOURNAL, `${lines.join('\n')}\n`)
  writeFileSync(BRIDGE, JSON.stringify({ o1: { event: 'SENT', reason: null, detail: null, trade_id: '555', market: 'XAUUSD',
                                               at: '2026-12-01T13:34:30+00:00' } }))
  writeFileSync(LEDGER, JSON.stringify([{ trade_id: '555', setup_id: 'o1', instrument: 'XAUUSD', direction: 'LONG',
    kind: 'MARKET', lots: 0.1, tickets: [555], stop_loss: 2680.0, take_profit: 2712.0, status: 'OPEN',
    placed_at: '2026-12-01T13:34:30+00:00', filled_at: '2026-12-01T13:34:31+00:00', fill_price: 2690.4, closed_at: null }]))
}

export function removeFixtures() {
  for (const f of [JOURNAL, BRIDGE, LEDGER]) rmSync(f, { force: true })
}
