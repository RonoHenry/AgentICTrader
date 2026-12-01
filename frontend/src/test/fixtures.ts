/**
 * Envelopes for the tests, typed by the API's schema: a field the API renames fails the type check here, before any
 * screen shows it. Fixtures exist only in tests (frontend-suite Requirement 2.2): the numbers are made up.
 */
import type {
  AccountEnvelope, BarsEnvelope, BridgeEnvelope, CalendarDay, CalendarEnvelope, CalendarEventsEnvelope, CallHistoryEnvelope, CallRow,
  CallsEnvelope, CallsScorecardEnvelope, ChainEnvelope, ControlEnvelope, JournalEntry, JournalEnvelope, LedgerEnvelope,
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
