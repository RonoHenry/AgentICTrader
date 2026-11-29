/**
 * Envelopes for the tests, typed by the API's schema: a field the API renames fails the type check here, before any
 * screen shows it. Fixtures exist only in tests (frontend-suite Requirement 2.2): the numbers are made up.
 */
import type { MetaEnvelope, StatusEnvelope } from '@/api/client'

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
    engine: { version: 'v1', window_hours: [0, 12], weekdays_only: true, day_open_hour: 17, indices_day_open_hour: 18,
              indices: ['GER40', 'UK100', 'US100', 'US30', 'US500'] },
    runner: { source: 'CALL', validated: true, every_s: 60, broker: 'mt5' },
    noculus_url: 'http://127.0.0.1:8765',
    console_origins: ['http://127.0.0.1:3100', 'http://localhost:3100'],
  },
}
