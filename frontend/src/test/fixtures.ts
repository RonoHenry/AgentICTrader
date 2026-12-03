/**
 * Envelopes for the tests, typed by the API's schema: a field the API renames fails the type check here, before any
 * screen shows it. Fixtures exist only in tests (frontend-suite Requirement 2.2): the numbers are made up.
 */
import type {
  AccountEnvelope, BarsEnvelope, BridgeEnvelope, CalendarDay, CalendarEnvelope, CalendarEventsEnvelope, CallHistoryEnvelope, CallRow,
  CallsEnvelope, CallsScorecardEnvelope, ChainEnvelope, ControlEnvelope, DisEnvelope, DisRow, HypothesesEnvelope, JournalEntry,
  NoculusEnvelope,
  RunCompareEnvelope, RunDetailEnvelope, RunRow, RunsEnvelope, RunStats, RunTrade, RunTradesEnvelope, ScorecardEnvelope, ScoreRow, JournalEnvelope, LedgerEnvelope,
  LimitsEnvelope, MachineEnvelope, MetaEnvelope, OthersEnvelope, StatusEnvelope,
} from '@/api/client'

export const okStatus: StatusEnvelope = {
  state: 'OK',
  as_of: '2026-12-01T14:02:11Z',
  source: 'data/research/thesis_engine/live/status.json',
  age_s: 23,
  error: null,
  data: {
    at: '2026-12-01T14:02:11Z',
    source: 'CALL',
    validated: true,
    every_s: 60,
    broker: 'mt5',
    broker_sync: [],
    markets: [
      {
        market: 'XAUUSD',
        state: 'ARMED',
        why: 'M1 CISD after the Asia-low sweep',
        theses: [{ side: 'BULLISH', draw: 2712.4, protected: 2655.0, since: '2026-11-29T22:00:00Z',
                   until: '2026-12-04T22:00:00Z' }],
        new: [{ at: '2026-12-01T13:58:00Z', frm: 'AT_LEVEL', to: 'ARMED', reason: 'M1 CISD after the Asia-low sweep' }],
        last: { at: '2026-12-01T13:58:00Z', frm: 'AT_LEVEL', to: 'ARMED', reason: 'M1 CISD after the Asia-low sweep' },
        paper_trades: [],
        broker_events: [],
        broker_trade: null,
      },
      {
        market: 'GBPUSD',
        state: 'FLAT',
        why: 'no call live: with no thesis nothing runs',
        theses: [],
        new: [],
        paper_trades: [],
        broker_events: null,
        broker_trade: null,
      },
    ],
  },
}

export const noStatus: StatusEnvelope = {
  state: 'NO_DATA',
  as_of: null,
  source: 'data/research/thesis_engine/live/status.json',
  age_s: null,
  data: null,
  error: 'no status yet: start python -m thesis_engine live (--broker mt5 --every 60 for the demo); '
    + 'it writes one at each cycle',
}

export const okMeta: MetaEnvelope = {
  state: 'OK',
  as_of: '2026-12-01T14:02:11Z',
  source: 'console_api',
  age_s: 0,
  error: null,
  data: {
    version: '0.1.0',
    data_root: 'D:\\fixture',
    markets: ['XAUUSD', 'EURUSD', 'GBPUSD', 'US100', 'US500', 'US30', 'GER40', 'UK100'],
    digits: { XAUUSD: 3, EURUSD: 5, GBPUSD: 5, US100: 2, US500: 2, US30: 1, GER40: 1, UK100: 2 },
    engine: { version: 'v1', window_hours: [0, 12], weekdays_only: true, day_open_hour: 17, indices_day_open_hour: 18,
              indices: ['GER40', 'UK100', 'US100', 'US30', 'US500'] },
    runner: { source: 'CALL', validated: true, every_s: 60, broker: 'mt5' },
    noculus_url: 'http://127.0.0.1:8765',
    console_origins: ['http://127.0.0.1:3100', 'http://localhost:3100'],
    api_url: 'http://127.0.0.1:8780',
  },
}

const ALL = ['XAUUSD', 'EURUSD', 'GBPUSD', 'US100', 'US500', 'US30', 'GER40', 'UK100']

export const okLedger: LedgerEnvelope = {
  state: 'OK',
  as_of: '2026-12-01T14:01:00Z',
  source: 'data/live/te_mt5_ledger.json',
  age_s: 60,
  error: null,
  data: {
    trades: [{
      trade_id: '555', order_id: 'o1', market: 'XAUUSD', direction: 'LONG', kind: 'MARKET', tickets: ['555'],
      split: false, entry: null, stop: 2680.0, target: 2712.4, lots: 0.1, status: 'OPEN',
      placed_at: '2026-12-01T13:58:30Z', filled_at: '2026-12-01T13:58:30Z', closed_at: null, fill: 2690.9,
      exit_reason: null, break_even: null, result_r: null, result_money: null, result_note: 'open',
      diverged: [{ code: 'FILL', detail: 'paper filled at 2690.1, the broker at 2690.9: 0.8 apart, more than the spread 0.25' }],
    }],
    paper_only: [{
      order_id: 'o9', market: 'US500', direction: 'LONG', fill: 6041.0, state: 'CLOSED', net_r: 3.1,
      decision: 'REFUSED', reason: 'IN_TRADE', detail: '601 is open',
    }],
  },
}

export const okCalendar: CalendarEnvelope = {
  state: 'OK',
  as_of: '2026-11-20T10:00:00Z',
  source: 'data/research/calendar/mt5-calendar.parquet',
  age_s: 100,
  error: null,
  data: {
    day: '2026-12-01', first_date: '2024-09-02', last_date: '2026-12-31', covered: true,
    events: [{ at: '2026-12-01T13:30:00Z', currency: 'USD', country: 'US', event: 'CPI m/m', importance: 'HIGH',
               actual: null, forecast: 0.3, previous: 0.2, markets: ALL }],
    engine_note: 'V1 applies no news blackout: the Thesis Engine has no calendar rule, so it trades through these releases',
  },
}

export const uncoveredCalendar: CalendarDay = {
  ...okCalendar.data!, last_date: '2026-10-16', covered: false, events: [],
}

export const okControl: ControlEnvelope = {
  state: 'OK',
  as_of: '2026-12-01T14:02:14Z',
  source: 'data/live/te_control.json + te_control_ack.json',
  age_s: 166,
  error: null,
  data: {
    mode: 'HALTED', seq: 1, pending: null,
    request: { seq: 1, action: 'KILL', at: '2026-12-01T14:02:11Z', by: 'console', note: null },
    ack: { seq: 1, action: 'KILL', at: '2026-12-01T14:02:14Z', mode: 'HALTED',
           closed: [{ trade_id: '555', ticket: '555', market: 'XAUUSD', error: null }], cancelled: [], failed: [], error: null },
  },
}

export const okBridge: BridgeEnvelope = {
  state: 'OK',
  as_of: '2026-12-01T13:55:00Z',
  source: 'data/live/te_bridge.json',
  age_s: 600,
  error: null,
  data: [
    { order_id: 'o3', market: 'EURUSD', event: 'MISSED', reason: 'STALE', detail: 'placed 2026-12-01T13:15:00+00:00',
      trade_id: null, at: '2026-12-01T13:55:00Z', followed: null },
    { order_id: 'o2', market: 'XAUUSD', event: 'REFUSED', reason: 'IN_TRADE', detail: '555 is open', trade_id: null,
      at: '2026-12-01T13:45:00Z', followed: null },
    { order_id: 'o1', market: 'XAUUSD', event: 'SENT', reason: null, detail: null, trade_id: '555',
      at: '2026-12-01T13:35:00Z', followed: null },
  ],
}

export const okAccount: AccountEnvelope = {
  state: 'OK',
  as_of: '2026-12-01T14:02:00Z',
  source: 'data/live/te_mt5_account.json',
  age_s: 11,
  error: null,
  data: { balance: 9950, equity: 9890, first_balance: 10000, open_trades: 1, daily_dd_pct: 1.1, weekly_dd_pct: 1.1,
          risk_per_trade: 0.01, budget: 100 },
}

export const okLimits: LimitsEnvelope = {
  state: 'OK',
  as_of: '2026-12-01T14:02:11Z',
  source: 'services.risk_engine.main',
  age_s: 0,
  error: null,
  data: { daily_dd_pct: 3, weekly_dd_pct: 6, max_open_trades: 3, one_per_market: true, risk_per_trade: 0.01 },
}
const TH = 'th-gold-call'
const entry = (over: Partial<JournalEntry> & Pick<JournalEntry, 'id' | 'at' | 'kind' | 'title'>): JournalEntry => ({
  market: 'XAUUSD', detail: null, thesis_id: null, order_id: null, trade_id: null, ...over,
})

/** The merged timeline, newest first: a kill, the trade's exit and fills, the bridge, the machine's moves. */
export const JOURNAL: JournalEntry[] = [
  entry({ id: 'e-ack', at: '2026-12-01T14:02:14Z', kind: 'control', market: null, title: 'KILL done by the runner: now HALTED',
          detail: 'closed 1, cancelled 0, failed 0' }),
  entry({ id: 'e-exit', at: '2026-12-01T14:00:00Z', kind: 'exit', title: 'paper exit TP at 2712 · +2.10R', thesis_id: TH, order_id: 'o1' }),
  entry({ id: 'e-refused', at: '2026-12-01T13:45:00Z', kind: 'bridge', title: 'REFUSED · IN_TRADE', detail: '555 is open',
          order_id: 'o2' }),
  entry({ id: 'e-mt5', at: '2026-12-01T13:35:00Z', kind: 'broker', title: 'MT5 filled at 2690.4', order_id: 'o1', trade_id: '555' }),
  entry({ id: 'e-fill', at: '2026-12-01T13:35:00Z', kind: 'fill', title: 'paper filled at 2690.1', order_id: 'o1' }),
  entry({ id: 'e-sent', at: '2026-12-01T13:35:00Z', kind: 'bridge', title: 'SENT → trade 555', order_id: 'o1', trade_id: '555' }),
  entry({ id: 'e-intent', at: '2026-12-01T13:34:00Z', kind: 'intent', title: 'intent MARKET LONG at 2690 · stop 2680 · target 2712',
          thesis_id: TH, order_id: 'o1' }),
  entry({ id: 'e-armed', at: '2026-12-01T13:25:00Z', kind: 'transition', title: 'AT_LEVEL → ARMED',
          detail: 'M5 swept the Asia low: waiting for the M1 CISD', thesis_id: TH }),
  entry({ id: 'e-us500', at: '2026-12-01T13:20:00Z', kind: 'transition', market: 'US500', title: 'FLAT → THESIS',
          detail: 'your call: bearish', thesis_id: 'th-us' }),
]

export const okJournal: JournalEnvelope = {
  state: 'OK',
  as_of: '2026-12-01T14:02:14Z',
  source: 'data/research/thesis_engine/live/<market>.jsonl, data/live/te_bridge.json, te_mt5_ledger.json, '
    + 'te_control_ack.json, console_audit.jsonl',
  age_s: 3,
  error: null,
  data: {
    entries: JOURNAL, next: null, total: JOURNAL.length,
    sources: [{ source: 'data/research/thesis_engine/live/XAUUSD.jsonl', state: 'OK', error: null, entries: 6 },
              { source: 'data/live/te_bridge.json', state: 'OK', error: null, entries: 2 }],
  },
}

export const okChain: ChainEnvelope = {
  state: 'OK', as_of: '2026-12-01T14:02:20Z', source: okJournal.source, age_s: 0, error: null,
  data: {
    market: 'XAUUSD', thesis_id: TH, order_id: 'o1', outcome: 'TP +2.10R', note: null,
    steps: [
      { step: 'thesis', at: '2026-11-30T22:00:00Z', title: 'BULLISH thesis · draw 2712 · protected 2670',
        detail: 'CALL: your call for the week' },
      { step: 'level', at: '2026-12-01T13:15:00Z', title: 'level H1 FVG 2684-2688.5', detail: 'price reached the H1 FVG' },
      { step: 'hand', at: '2026-12-01T13:25:00Z', title: 'hand: swept the Asia low at 2685.2',
        detail: 'M5 swept the Asia low: waiting for the M1 CISD' },
      { step: 'order', at: '2026-12-01T13:34:00Z', title: 'order MARKET LONG at 2690 · stop 2680 · target 2712',
        detail: 'bridge: SENT → trade 555' },
      { step: 'fill', at: '2026-12-01T13:35:00Z', title: 'paper filled at 2690.1', detail: 'MT5 filled at 2690.4, ticket 555' },
      { step: 'exit', at: '2026-12-01T14:00:00Z', title: 'paper exit TP at 2712 · +2.10R', detail: 'MT5: still open' },
    ],
  },
}

const RUNNER_AT = '2026-12-01T14:04:00Z'
const callRow = (over: Partial<CallRow> & Pick<CallRow, 'market'>): CallRow => ({
  price: null, price_at: null, price_source: null, call: null, open_trade: null,
  runner: { state: 'NONE', detail: 'no call: FLAT this week', side: null, draw: null, protected: null, since: null, at: RUNNER_AT },
  ...over,
})

/** The week of Mon 30 Nov 2026: gold called and in the runner, EURUSD called and pending, the rest not called. */
export const okCalls: CallsEnvelope = {
  state: 'OK', as_of: '2026-12-01T13:00:00Z', source: 'data/journal/context/calls.json + data/research/thesis_engine/live/status.json',
  age_s: 3900, error: null,
  data: {
    week: '2026-11-30', opens: '2026-11-29T22:00:00Z', closes: '2026-12-04T22:00:00Z', open: true, closed: false,
    weeks: ['2026-11-30', '2026-11-23'], called: 2,
    rows: [
      callRow({ market: 'XAUUSD', price: 2684.3, price_at: '2026-12-01T14:04:58Z', price_source: 'TERMINAL',
        call: { side: 'BULLISH', draw: 2712.4, protected: 2655.0, note: 'the Asia high', made_at: '2026-11-29T10:00:00Z',
                since: '2026-11-29T22:00:00Z', late: false, versions: 1 },
        runner: { state: 'IN_USE', detail: 'the runner trades this call (its cycle at Tue 14:04 UTC)', side: 'BULLISH',
                  draw: 2712.4, protected: 2655.0, since: '2026-11-29T22:00:00Z', at: RUNNER_AT } }),
      callRow({ market: 'EURUSD', price: 1.0498, price_at: '2026-12-01T14:04:58Z', price_source: 'TERMINAL',
        call: { side: 'BEARISH', draw: 1.0412, protected: 1.0577, note: '', made_at: '2026-12-01T14:05:00Z',
                since: '2026-12-01T14:05:00Z', late: true, versions: 2 },
        runner: { state: 'PENDING', detail: "saved after the runner's last cycle (Tue 14:04 UTC): it takes it at the next",
                  side: null, draw: null, protected: null, since: null, at: RUNNER_AT } }),
      callRow({ market: 'GBPUSD', price: 1.2712, price_source: 'TERMINAL', price_at: '2026-12-01T14:04:58Z',
        open_trade: { paper: true, broker_trade_id: '556', direction: 'SHORT' },
        runner: { state: 'NONE', detail: 'no call: FLAT this week', side: null, draw: null, protected: null, since: null,
                  at: RUNNER_AT } }),
      ...['US100', 'US500', 'US30', 'GER40', 'UK100'].map((market) => callRow({ market })),
    ],
  },
}

export const okCallsScorecard: CallsScorecardEnvelope = {
  state: 'OK', as_of: '2026-12-01T13:00:00Z', source: 'data/journal/context/calls.json + data/research/snapshots', age_s: 3900,
  error: null,
  data: {
    rows: [
      { market: 'XAUUSD', week: '2026-11-30', side: 'BULLISH', draw: 2712.4, protected: 2655.0, made_at: '2026-11-29T10:00:00Z',
        late: false, final: false, scored: false, hit: null, outcome: null, at: null, walk: null, week_open: null, week_close: null,
        note: 'no bars cover this week: the snapshots end before it (export a newer one)' },
      { market: 'XAUUSD', week: '2026-11-23', side: 'BULLISH', draw: 2700.0, protected: 2600.0, made_at: '2026-11-22T10:00:00Z',
        late: false, final: true, scored: true, hit: true, outcome: 'delivered', at: '2026-11-25T15:00:00Z', walk: 0.48,
        week_open: 2650.0, week_close: 2702.0, note: null },
      { market: 'EURUSD', week: '2026-11-23', side: 'BEARISH', draw: 1.03, protected: 1.08, made_at: '2026-11-22T10:00:00Z',
        late: false, final: true, scored: true, hit: false, outcome: 'expired', at: null, walk: 0.5, week_open: 1.05,
        week_close: 1.06, note: null },
    ],
    total: { n: 28, hits: 15, rate: 15 / 28, low: 0.358, high: 0.708 },
    coin: 0.5, break_even: [0.57, 0.6], bars: 'data/research/snapshots/*/<market>_M1.parquet',
  },
}

export const okOthers: OthersEnvelope = {
  state: 'OK', as_of: '2026-12-01T14:05:00Z', source: 'data/research/theses/dis_theses.json + data/research/theses/llm_weekly.json',
  age_s: 0, error: null,
  data: {
    week: '2026-11-30',
    rows: ['XAUUSD', 'EURUSD', 'GBPUSD', 'US100', 'US500', 'US30', 'GER40', 'UK100'].map((market) => ({
      market,
      sides: market === 'XAUUSD' || market === 'GBPUSD' ? [
        { source: 'DIS' as const, label: 'AlgoMindDIS (reader v0)', side: 'BEARISH', draw: 2600.0, protected: 2750.0,
          since: '2026-11-29T22:00:00Z', validated: false, note: 'unvalidated: AlgoMindDIS failed its test (H-AE)' },
        { source: 'LLM' as const, label: 'the language model', side: 'BULLISH', draw: 2750.0, protected: 2600.0,
          since: '2026-11-29T22:00:00Z', validated: false, note: 'unvalidated: an exploration (H-AV), never tested' },
      ] : [],
    })),
    sources: [{ source: 'data/research/theses/dis_theses.json', state: 'OK', error: null, entries: 2 },
              { source: 'data/research/theses/llm_weekly.json', state: 'OK', error: null, entries: 2 }],
  },
}

/** New York wall seconds, as the bars' axis reads them. */
export const WALL = (ny: string) => Date.UTC(+ny.slice(0, 4), +ny.slice(5, 7) - 1, +ny.slice(8, 10), +ny.slice(11, 13),
                                             +ny.slice(14, 16)) / 1000

/** XAUUSD H1 from Tue 1 Dec 2026 03:00 to 09:00 New York, the 10:00 bar forming; from a snapshot. */
export const okBars: BarsEnvelope = {
  state: 'OK', as_of: '2026-12-01T15:00:00Z', source: 'data/research/snapshots/mt5-m1-2026-11b/XAUUSD_M1.parquet', age_s: 30,
  error: null,
  data: {
    market: 'XAUUSD', tf: 'H1', source: 'SNAPSHOT', snapshot: 'mt5-m1-2026-11b', market_open: true, note: null,
    last: '2026-12-01T15:00:00Z',
    bars: Array.from({ length: 7 }, (_, i) => ({ time: WALL('2026-12-01 03:00') + i * 3600, open: 2680 + i, high: 2683 + i,
                                                 low: 2678 + i, close: 2681 + i })),
    forming: { time: WALL('2026-12-01 10:00'), open: 2687, high: 2690, low: 2686, close: 2689 },
  },
}

export const okMachine: MachineEnvelope = {
  state: 'OK', as_of: '2026-12-01T15:00:00Z', source: 'data/research/thesis_engine/live/XAUUSD.jsonl', age_s: 10, error: null,
  data: {
    market: 'XAUUSD',
    theses: [{ id: 'th1', side: 'BULLISH', draw: 2712.4, protected: 2655, since: '2026-11-29T22:00:00Z',
               until: '2026-12-04T22:00:00Z', source: 'CALL', note: '' }],
    transitions: [
      { at: '2026-11-29T22:00:00Z', frm: 'FLAT', to: 'THESIS', reason: 'your call: bullish, draw 2712.4', thesis_id: 'th1',
        level_id: null, order_id: null },
      { at: '2026-12-01T09:10:00Z', frm: 'THESIS', to: 'AT_LEVEL', reason: 'price reached the H1 FVG', thesis_id: 'th1',
        level_id: 'lv1', order_id: null },
      { at: '2026-12-01T11:25:00Z', frm: 'AT_LEVEL', to: 'ARMED', reason: 'M5 swept the Asia low: waiting for the M1 CISD',
        thesis_id: 'th1', level_id: 'lv1', order_id: null },
      { at: '2026-12-01T12:34:00Z', frm: 'ARMED', to: 'IN_TRADE', reason: 'M1 CISD: a market order', thesis_id: 'th1',
        level_id: 'lv1', order_id: 'o1' },
      { at: '2026-12-01T15:20:00Z', frm: 'IN_TRADE', to: 'SPENT', reason: 'in the forming hour', thesis_id: 'th1',
        level_id: 'lv1', order_id: null },
    ],
    levels: [{ id: 'lv1', tf: 'H1', kind: 'FVG', side: 'BULLISH', low: 2684, high: 2688.5, at: '2026-12-01T09:10:00Z' }],
    intents: [{ order_id: 'o1', thesis_id: 'th1', at: '2026-12-01T12:34:00Z', side: 'BULLISH', kind: 'MARKET', entry: 2690,
                stop: 2680, target: 2712 }],
    fills: [{ order_id: 'o1', at: '2026-12-01T12:35:00Z', event: 'FILLED', price: 2690.1 }],
    trades: [],
  },
}

export const okCallsHistory: CallHistoryEnvelope = {
  state: 'OK', as_of: '2026-11-29T10:00:00Z', source: 'data/journal/context/calls.json', age_s: 100, error: null,
  data: [{ market: 'XAUUSD', week: '2026-11-30', side: 'BULLISH', draw: 2712.4, protected: 2655, since: '2026-11-29T22:00:00Z',
           closes: '2026-12-04T22:00:00Z' }],
}

export const okCalendarEvents: CalendarEventsEnvelope = {
  state: 'OK', as_of: '2026-11-20T10:00:00Z', source: 'data/research/calendar/mt5-calendar.parquet', age_s: 100, error: null,
  data: { first_date: '2024-09-02', last_date: '2026-12-31', covered: true,
          events: [{ at: '2026-12-01T13:30:00Z', currency: 'USD', country: 'US', event: 'CPI m/m', importance: 'HIGH',
                     actual: null, forecast: 0.3, previous: 0.2, markets: ['XAUUSD'] }] },
}

/** AlgoMindDIS's map of XAUUSD over five D1 closes, Tue 24 to Mon 30 Nov 2026: established bullish on the 25th,
 * challenged on the 30th. Each close is 17:00 New York (22:00 UTC in November). */
const disRow = (day: string, state: string, side: string | null, bullish: number, bearish: number): DisRow => ({
  open: WALL(`${day} 17:00`) - 86400, close: WALL(`${day} 17:00`), close_at: `${day}T22:00:00Z`, state, side,
  draw: side ? 2712.4 : null, protected: side ? 2655 : null, bullish, bearish })

export const okDis: DisEnvelope = {
  state: 'OK', as_of: '2026-11-30T22:00:00Z', source: 'data/research/snapshots/mt5-m1-2026-11b/XAUUSD_M1.parquet',
  age_s: 61_200, error: null,
  data: {
    market: 'XAUUSD', version: 'v2', validated: false,
    tested: 'UNVALIDATED: AlgoMindDIS failed its tests (H-AE, H-AF). v1 was tested 1996-2022 (H-AF, failed): its sides '
      + 'reached their draw 12.4% of the time, random starts at the same distances 12.4%. Shown to watch, not to trade.',
    days: 1386, first_day: '2021-07-16', at: WALL('2026-11-30 17:00'),
    rows: [disRow('2026-11-24', 'UNDETERMINED', null, 0.31, 0.22), disRow('2026-11-25', 'BULLISH', 'BULLISH', 0.53, 0.26),
           disRow('2026-11-26', 'BULLISH', 'BULLISH', 0.55, 0.24), disRow('2026-11-27', 'BULLISH', 'BULLISH', 0.5, 0.3),
           disRow('2026-11-30', 'TRANSITIONAL', 'BULLISH', 0.41, 0.47)],
    transitions: [
      { close: WALL('2026-11-25 17:00'), close_at: '2026-11-25T22:00:00Z', previous: 'UNDETERMINED', new: 'BULLISH',
        trigger: 'established: 0.53 vs 0.26' },
      { close: WALL('2026-11-30 17:00'), close_at: '2026-11-30T22:00:00Z', previous: 'BULLISH', new: 'TRANSITIONAL',
        trigger: 'the D1 structure broke bearish' },
    ],
    detail: {
      close: WALL('2026-11-30 17:00'), close_at: '2026-11-30T22:00:00Z', version: 'v2', state: 'TRANSITIONAL', side: 'BULLISH',
      since: WALL('2026-11-25 17:00'), draw: 2712.4, protected: 2655, closes: 4, bullish: 0.41, bearish: 0.47, htf: [0.6, 0.2],
      categories: { STRUCTURE: [0, 1], LIQUIDITY: [0.5, 0], PREMIUM_DISCOUNT: [1, 0], PD_ARRAY: [0.75, 0],
                    DELIVERY: [0.375, 0.25] },
      weights: { STRUCTURE: 0.25, LIQUIDITY: 0.25, PREMIUM_DISCOUNT: 0.2, PD_ARRAY: 0.15, DELIVERY: 0.15 },
      bar: { score: 0.5, lead: 0.2, challenge: 0.3 },
      supporting: [{ category: 'PREMIUM_DISCOUNT', direction: 'BULLISH', tf: 'W1', significance: 0.8, text: 'price in the W1 discount' },
                   { category: 'PD_ARRAY', direction: 'BULLISH', tf: 'D1', significance: 0.6, text: 'a D1 bullish FVG holds' }],
      conflicting: [{ category: 'STRUCTURE', direction: 'BEARISH', tf: 'D1', significance: 0.9, text: 'the D1 structure broke bearish' }],
      evidence: [{ category: 'PREMIUM_DISCOUNT', direction: 'BULLISH', tf: 'W1', significance: 0.8, text: 'price in the W1 discount' },
                 { category: 'PD_ARRAY', direction: 'BULLISH', tf: 'D1', significance: 0.6, text: 'a D1 bullish FVG holds' },
                 { category: 'STRUCTURE', direction: 'BEARISH', tf: 'D1', significance: 0.9, text: 'the D1 structure broke bearish' }],
      frames: {
        MN1: { structure: 'BULLISH', delivery: 'BULLISH_DELIVERY',
               range: { low: 2400, high: 2800, eq: 2600, zone: 'PREMIUM', position: 0.21, valid: true } },
        W1: { structure: 'BULLISH', delivery: 'TRANSITIONAL',
              range: { low: 2610, high: 2740, eq: 2675, zone: 'DISCOUNT', position: -0.12, valid: false } },
        D1: { structure: 'BEARISH', delivery: 'TRANSITIONAL', range: null },
      },
      arrays: [
        { tf: 'D1', kind: 'FVG', direction: 'BULLISH', low: 2660, high: 2671.5, formed: WALL('2026-11-24 17:00'), zone: 'DISCOUNT',
          counts: true, displaced: true, after_sweep: false },
        { tf: 'W1', kind: 'OB', direction: 'BEARISH', low: 2730, high: 2745, formed: null, zone: 'PREMIUM', counts: false,
          displaced: null, after_sweep: null },
      ],
      objectives: {
        BULLISH: [{ tf: 'W1', source: 'SWING', price: 2712.4, kind: 'BSL', status: 'UNTAKEN', significance: 0.82,
                    text: 'the W1 high 2712.4' }],
        BEARISH: [{ tf: 'D1', source: 'SWING', price: 2655, kind: 'SSL', status: 'UNTAKEN', significance: 0.64,
                    text: 'the D1 low 2655.0' }],
      },
      draw_text: 'the W1 high 2712.4',
      narrative: 'XAUUSD at 2026-12-01 00:00 UTC: TRANSITIONAL (BULLISH), confidence 0.41.\nDelivery on D1: TRANSITIONAL.',
      time: 'Monday', volatility: { adr: 31.2, ratio: 1.4, phase: 'expansion' },
    },
  },
}

/** The scorecard: one part in each relation to its null, one too small, one with nothing written yet. */
const scoreRow = (row: Partial<ScoreRow> & Pick<ScoreRow, 'part' | 'label' | 'measure' | 'source'>): ScoreRow => ({
  unvalidated: false, state: 'OK', n: 0, minimum: row.measure === 'hit rate' ? 20 : 30, value: null, low: null, high: null,
  hits: null, interval: row.measure === 'hit rate' ? 'Wilson 95%' : 'bootstrap 95%', unscored: 0, note: null,
  nulls: [{ label: 'coin', value: 0.5, low: null, high: null, n: null }], ...row })

export const okScorecard: ScorecardEnvelope = {
  state: 'OK', as_of: '2026-12-01T14:05:00Z', source: 'console_api.scorecard', age_s: 0, error: null,
  data: {
    rows: [
      scoreRow({ part: 'calls', label: 'Your weekly calls', measure: 'hit rate', source: 'data/journal/context/calls.json',
                 n: 28, value: 0.54, low: 0.35, high: 0.72, hits: 15,
                 nulls: [{ label: 'coin', value: 0.5, low: null, high: null, n: null },
                         { label: 'break-even', value: null, low: 0.57, high: 0.6, n: null }] }),
      scoreRow({ part: 'blind', label: 'Your blind weekly calls', measure: 'hit rate',
                 source: 'data/journal/weekly_blind/calls.jsonl', n: 40, value: 0.66, low: 0.51, high: 0.78, hits: 26,
                 nulls: [{ label: 'coin', value: 0.5, low: null, high: null, n: null },
                         { label: 'drift', value: 0.55, low: null, high: null, n: 40 }] }),
      scoreRow({ part: 'dis', label: 'AlgoMindDIS side', measure: 'hit rate', unvalidated: true,
                 source: 'data/research/theses/dis_theses.json', n: 120, value: 0.41, low: 0.32, high: 0.49, hits: 49,
                 unscored: 3, note: '3 market-weeks without bars to score it on' }),
      scoreRow({ part: 'llm', label: 'Language-model side', measure: 'hit rate', unvalidated: true,
                 source: 'data/research/theses/llm_weekly.json', n: 16, note: 'n too small (16 of 20)' }),
      scoreRow({ part: 'demo', label: 'V1 on the demo', measure: 'R per trade', state: 'NO_DATA',
                 source: 'data/live/te_mt5_ledger.json',
                 note: 'no broker trades yet: python -m thesis_engine live --broker mt5 writes data/live/te_mt5_ledger.json '
                   + 'once it places an order',
                 nulls: [{ label: '0R', value: 0, low: null, high: null, n: null },
                         { label: 'the paper copy', value: null, low: null, high: null, n: 0 }] }),
    ],
    equity: {
      state: 'OK', source: 'data/live/te_mt5_equity.jsonl', note: null,
      points: [{ t: '2026-11-30T15:00:00Z', balance: 10_000, equity: 10_000, open_trades: 0 },
               { t: '2026-11-30T21:30:00Z', balance: 10_050, equity: 10_050, open_trades: 0 },
               { t: '2026-11-30T23:00:00Z', balance: 10_050, equity: 10_040, open_trades: 1 },
               { t: '2026-12-01T14:00:00Z', balance: 10_100, equity: 10_100, open_trades: 0 }],
      day_closes: [{ date: '2026-11-30', t: '2026-11-30T21:30:00Z', balance: 10_050, equity: 10_050 }],
    },
    road: {
      state: 'OK', source: 'config/research/road.toml', note: null,
      stages: [
        { id: 'replay', name: 'Replay', status: 'passed', verdict: 'H-AG PASSES',
          bar: "H-AG, V1 with the week's real side (hindsight): ORACLE net R > 0 with its interval above 0",
          registered: 'docs/research/SEARCH_2018_2024.md', result: 'docs/research/THESIS_ENGINE_HAG.md',
          evidence: 'H-AG PASSES: docs/research/THESIS_ENGINE_HAG.md', note: '' },
        { id: 'demo', name: 'Demo', status: 'no bar', verdict: null, bar: null, registered: null, result: null,
          evidence: 'V1 on the demo: n too small (0 of 30)', note: 'no pre-registered bar yet' },
        { id: 'small_live', name: 'Small live', status: 'waits', verdict: null, bar: null, registered: null, result: null,
          evidence: null, note: 'no pre-registered bar yet; waits for Demo' },
        { id: 'live', name: 'Live', status: 'waits', verdict: null, bar: null, registered: null, result: null,
          evidence: null, note: 'no pre-registered bar yet; waits for Small live' },
      ],
    },
  },
}

/** Two backtest runs: the base and a variant, one written from a dirty tree. */
const RUN_A = 'a'.repeat(64)
const RUN_B = 'b'.repeat(64)
const runRow = (row: Partial<RunRow> & Pick<RunRow, 'id' | 'variant'>): RunRow => ({
  study: 'baseline-2026q3', windows: [['2025-01-01T00:00:00+00:00', '2025-07-01T00:00:00+00:00']],
  markets: ['XAUUSD', 'EURUSD'], trades: 116, net_r: 0.25, low: -0.19, high: 0.73, win_rate: 0.19, evidence: 'sufficient',
  commit: '53ebc7e9e1e7956cd24b5ae428c4faa4ab0ed71d', dirty: false, created_at: '2026-10-28T12:47:55Z',
  final_validation: false, report: true, state: 'OK', note: null, ...row })
export const RUNS = { a: RUN_A, b: RUN_B }

export const okRuns: RunsEnvelope = {
  state: 'OK', as_of: '2026-12-02T12:00:00Z', source: 'data/backtests', age_s: 0, error: null,
  data: [runRow({ id: RUN_B, variant: 'min_rr_5', trades: 99, net_r: -0.12, low: -0.49, high: 0.28, dirty: true,
                  commit: 'a1c84982' + '0'.repeat(32), created_at: '2026-10-29T09:00:00Z', report: false }),
         runRow({ id: RUN_A, variant: 'base' })],
}

const stats = (over: Partial<RunStats> = {}): RunStats => ({
  trades: 116, wins: 22, win_rate: 0.19, avg_gross_r: 0.4, avg_net_r: 0.25, total_net_r: 29, expectancy_r: 0.25,
  expectancy_ci: [-0.19, 0.73], profit_factor: 1.3, max_drawdown_r: 14.2, max_drawdown_pct: 13.5, longest_losing_streak: 11,
  avg_holding_minutes: 95, avg_cost_r: 0.15, avg_cost_r_spread: 0.13, avg_cost_r_slippage: 0.02, avg_cost_r_commission: 0,
  avg_cost_r_swap: 0, cost_share: 0.37, evidence: 'sufficient', ...over })

export const okRun: RunDetailEnvelope = {
  state: 'OK', as_of: '2026-12-02T12:00:00Z', source: `data/backtests/${RUN_A}`, age_s: 0, error: null,
  data: {
    run: runRow({ id: RUN_A, variant: 'base' }), overall: stats(),
    breakdowns: {
      instrument: { EURUSD: stats({ trades: 60, avg_net_r: 0.4, expectancy_ci: [0.05, 0.8] }),
                    XAUUSD: stats({ trades: 9, avg_net_r: -1.05, expectancy_ci: [-1.09, -1.02], evidence: 'insufficient' }) },
      direction: { LONG: stats({ trades: 70 }), SHORT: stats({ trades: 46, avg_net_r: -0.1, expectancy_ci: [-0.6, 0.4] }) },
    },
    windows: [], counts: { rows: 70797, orders: 163, filled: 116, unfilled: 47, open_at_end: 0 },
    r_series: [{ at: '2025-01-03T19:38:00Z', r: -1.03, instrument: 'EURUSD', order_id: 'sim-000002' },
               { at: '2025-01-06T14:16:00Z', r: 4.42, instrument: 'GBPUSD', order_id: 'sim-000003' },
               { at: '2025-01-06T14:30:00Z', r: -0.91, instrument: 'US100', order_id: 'sim-000004' },
               { at: '2025-01-07T15:00:00Z', r: 0.2, instrument: 'XAUUSD', order_id: 'sim-000005' }],
    report: `/api/research/runs/${RUN_A}/report.html`, engine: 'e'.repeat(64), broker_profile: 'exness-standard',
    costs_from: 'Exness (KE) Limited / ExnessKE-MT5Trial9, exported 2026-10-05', holdout_start: '2026-07-07',
    news_filter: 'not_applied', ai_modifiers: 'disabled',
  },
}

/** A backtest trade at 08:35 New York on Tue 1 Dec 2026, inside okBars' hours. */
export const RUN_TRADE: RunTrade = {
  order_id: 'sim-000002', instrument: 'XAUUSD', direction: 'LONG', grade: 'A', setup_id: 's2', order_kind: 'LIMIT',
  killzone: 'NY_AM', time_window: 'NY_AM_KILLZONE', reason: 'a raid of the Asia low', signal_at: '2026-12-01T13:15:00Z',
  placed_at: '2026-12-01T13:20:00Z', filled_at: '2026-12-01T13:35:00Z', entry: 2684, stop: 2679, target: 2699,
  fill: 2684.2, closed_at: '2026-12-01T13:55:00Z', exit: 2699, exit_reason: 'TP', gross_r: 3.1, net_r: 2.96, mae_r: -0.3,
  mfe_r: 3.1, holding_minutes: 20, lots: 0.44, risk_amount: 100, pnl: 296,
}

export const okRunTrades: RunTradesEnvelope = {
  state: 'OK', as_of: '2026-12-02T12:00:00Z', source: `data/backtests/${RUN_A}/journal.csv`, age_s: 0, error: null,
  data: { run: RUN_A, total: 2, next: null, trades: [RUN_TRADE, { ...RUN_TRADE, order_id: 'sim-000003', instrument: 'EURUSD',
    direction: 'SHORT', fill: 1.0503, entry: 1.0503, stop: 1.0513, target: 1.0473, exit: 1.0513, exit_reason: 'SL',
    net_r: -1.04, pnl: -104, filled_at: '2026-12-01T14:10:00Z', closed_at: '2026-12-01T14:30:00Z' }] },
}

export const okCompare: RunCompareEnvelope = {
  state: 'OK', as_of: '2026-12-02T12:00:00Z', source: 'data/backtests', age_s: 0, error: null,
  data: { a: okRuns.data![1], b: okRuns.data![0], n_a: 116, n_b: 99, difference: -0.37, low: -0.95, high: 0.21,
          same_data: true, differs: ['variant', 'git_commit', 'git_dirty'], note: null },
}

export const okHypotheses: HypothesesEnvelope = {
  state: 'OK', as_of: '2026-12-02T12:00:00Z', source: 'config/research/hypotheses', age_s: 0, error: null,
  data: {
    ledger: 'docs/research/ledger.csv',
    hypotheses: [
      { id: 'H001', title: "The engine's bias picks the side whose draw gets delivered", family: 'bias',
        statement: 'Bias is judged by what the D1 candle delivers, not by its close.', created: '2026-10-10',
        file: 'config/research/hypotheses/H001-bias-draw-delivered.toml', status: 'pre-registered', note: null,
        results: [{ test: 'H001.bullish', verdict: 'FAIL', run_at: '2026-11-01T10:00:00+00:00', n_events: 140,
                    stat_name: 'rate', stat: 0.54, stat_lo: 0.46, stat_hi: 0.62 }] },
      { id: 'H002', title: "A London raid of the Asian range reverses to the range's other side", family: 'po3',
        statement: 'A London raid of the Asian range reverses.', created: '2026-10-09',
        file: 'config/research/hypotheses/H002-asia-raid-reclaim.toml', status: 'draft',
        note: 'not pre-registered: committing the file registers it', results: [] },
      { id: 'H003', title: 'With the bias, a long from the objective below', family: 'bias', statement: 'Mirrored.',
        created: '2026-10-10', file: 'config/research/hypotheses/H003-bias-objective-touch.toml',
        status: 'changed since registered', note: 'changed since its commit: the registered version is the committed one',
        results: [] },
    ],
  },
}

/** Noculus's summary as on this machine: ten blind reads started and none revealed; three weekly calls, two sided. */
export const okNoculus: NoculusEnvelope = {
  state: 'OK', as_of: '2026-12-03T12:00:00Z', source: 'data/journal', age_s: 0, error: null,
  data: {
    url: 'http://127.0.0.1:8765',
    reads: { state: 'OK', source: 'data/journal/blind', days: 10, reading: 10, markets: ['EURUSD', 'XAUUSD'], revealed: 0,
             thesis_days: 0, no_thesis_days: 0, draw_rate: null, draw_low: null, draw_high: null, mean_p_coin: null,
             direction_accuracy: null, trades: 0, not_filled: 0, mean_r: null, total_r: 0, unreadable: 0, note: null },
    weekly: { state: 'OK', source: 'data/journal/weekly_blind/calls.jsonl', calls: 3, sided: 2, none: 0, recognised: 1,
              target: 300, agree: null, note: null,
              week: { n: 2, hit: 0, base: 0.4996, excess: -0.4996, lo: -0.554, hi: -0.4451 },
              race: { n: 2, hit: 0.5, base: 0.733, excess: -0.233, lo: -0.818, hi: 0.352 } },
  },
}
