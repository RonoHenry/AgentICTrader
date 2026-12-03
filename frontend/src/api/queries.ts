/**
 * One hook per endpoint (frontend-suite design.md "Data flow"). Each query's key starts with the stream topic that
 * changes it, so an event invalidates exactly the queries it concerns (Requirement 5.2): `['status', 'meta']` is
 * refetched with `['status']`, because the meta reads the runner's settings from its status. The ledger is also
 * refreshed by the topics that feed its divergence (stream.tsx `topicKeys`).
 */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api, unwrap } from './client'

export const queryKeys = {
  status: ['status'] as const,
  meta: ['status', 'meta'] as const,
  limits: ['status', 'limits'] as const,          // the risk per trade comes from the runner's status
  ledger: ['ledger'] as const,
  bridge: ['bridge'] as const,
  account: ['account'] as const,
  control: ['control'] as const,
  calendar: (day?: string) => ['calendar', day ?? 'today'] as const,
  // The Journal merges several files: every one of their topics refreshes it (stream.tsx FEEDS).
  timeline: (query: JournalQuery) => ['timeline', 'entries', query] as const,
  chain: (query: ChainQuery) => ['timeline', 'chain', query] as const,
  // The calls: the "calls" topic (calls.json) and the "status" topic (the call the runner trades on) refresh them.
  calls: (week?: string) => ['calls', 'week', week ?? 'this'] as const,
  callsScorecard: ['calls', 'scorecard'] as const,
  callsOthers: (week?: string) => ['calls', 'others', week ?? 'this'] as const,
  callsHistory: (market: string) => ['calls', 'history', market] as const,
  // The charts: the bars aren't a watched file (the terminal or a snapshot); the machine's records are its journal.
  bars: (query: BarsQuery) => ['bars', query] as const,
  machine: (market: string) => ['machine', market] as const,
  calendarEvents: (query: CalendarQuery) => ['calendar', 'events', query] as const,
  // The Map: AlgoMindDIS reads the D1 bars, which aren't a watched file either.
  dis: (query: DisQuery) => ['dis', query] as const,
  // The Scorecard: the calls, the ledger, the journals and the account's topics refresh it (stream.tsx FEEDS).
  scorecard: ['scorecard'] as const,
  // Research: a backtest run never changes once written; the hypotheses change by hand.
  runs: ['research', 'runs'] as const,
  run: (id: string) => ['research', 'run', id] as const,
  runTrades: (id: string) => ['research', 'run', id, 'trades'] as const,
  runTrade: (id: string, order: string) => ['research', 'run', id, 'trade', order] as const,
  compare: (a: string, b: string) => ['research', 'compare', a, b] as const,
  hypotheses: ['research', 'hypotheses'] as const,
  // Noculus's files aren't watched: its summary is read again when the window comes back into focus.
  noculus: ['noculus'] as const,
}

/** A run's trades a page at a time (`GET /api/research/runs/{id}/trades`). */
export const RUN_TRADES_PAGE = 500

export type BarsQuery = { market: string; tf: string; to?: string; limit?: number }
export type CalendarQuery = { from: string; to: string; market: string }
/** The Map at a D1 close (default the last), with the closes up to it (`GET /api/dis/{market}`). */
export type DisQuery = { market: string; at?: string; closes?: number }

/** The Journal's filters as the API reads them (`GET /api/journal`). */
export type JournalQuery = { market?: string; kind?: string; day?: string; q?: string; order?: string }
/** What an entry's chain is asked by (`GET /api/journal/chain`). */
export type ChainQuery = { market: string; order?: string; thesis?: string; at?: string }

export const JOURNAL_PAGE = 200

export function useStatus() {
  return useQuery({
    queryKey: queryKeys.status,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/live/status', { signal })),
  })
}

export function useMeta() {
  return useQuery({
    queryKey: queryKeys.meta,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/meta', { signal })),
  })
}

/** The broker's trades, with how each differs from the paper (Requirement 9). */
export function useLedger({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.ledger,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/hands/ledger', { signal })),
    enabled,
  })
}

/** What the bridge decided for each intent, newest first (Requirement 9.1). */
export function useBridge() {
  return useQuery({
    queryKey: queryKeys.bridge,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/hands/bridge', { signal })),
  })
}

/** The demo account as the runner last synced it (Requirement 9.3). */
export function useAccount() {
  return useQuery({
    queryKey: queryKeys.account,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/hands/account', { signal })),
  })
}

/** The risk gate's limits, read-only (Requirement 9.5). */
export function useLimits() {
  return useQuery({
    queryKey: queryKeys.limits,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/hands/limits', { signal })),
  })
}

/** Pause and the kill switch: the runner's acknowledged mode and the last request (Requirement 10). */
export function useControl() {
  return useQuery({
    queryKey: queryKeys.control,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/control', { signal })),
  })
}

/** A New York day's high-impact releases; refetched every 15 min, so the day rolls over by itself. */
export function useCalendar(day?: string) {
  return useQuery({
    queryKey: queryKeys.calendar(day),
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/calendar', { signal, params: { query: { day } } })),
    refetchInterval: 15 * 60_000,
  })
}

/**
 * The Journal's merged timeline, newest first, a page at a time (Requirement 11.1). Each page's `next` is the cursor of
 * the one after it; a refresh refetches the pages loaded, so the screen merges them by id.
 */
export function useTimeline(query: JournalQuery) {
  return useInfiniteQuery({
    queryKey: queryKeys.timeline(query),
    queryFn: async ({ signal, pageParam }) => unwrap(await api.GET('/api/journal', {
      signal, params: { query: { ...query, limit: JOURNAL_PAGE, ...(pageParam ? { cursor: pageParam } : {}) } },
    })),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.data?.next ?? null,
  })
}

/** An entry's chain, thesis → level → hand → order → fill → exit (Requirement 11.3); none without a market. */
export function useChain(query: ChainQuery | null) {
  return useQuery({
    queryKey: queryKeys.chain(query ?? { market: '' }),
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/journal/chain', { signal, params: { query: query! } })),
    enabled: query !== null,
  })
}

/** The week's calls, the price now and the call the runner trades on (Requirement 7.1, 7.5). */
export function useCalls(week?: string) {
  return useQuery({
    queryKey: queryKeys.calls(week),
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/calls', { signal, params: { query: { week } } })),
  })
}

/** Past calls scored, with the hit rate's interval (Requirement 7.6). */
export function useCallsScorecard() {
  return useQuery({
    queryKey: queryKeys.callsScorecard,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/calls/scorecard', { signal })),
  })
}

/** AlgoMindDIS's and the language model's sides for the week, unvalidated (Requirement 7.7). */
export function useCallsOthers(week?: string) {
  return useQuery({
    queryKey: queryKeys.callsOthers(week),
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/calls/others', { signal, params: { query: { week } } })),
  })
}

export type CallDraft = { week: string; side: 'BULLISH' | 'BEARISH' | 'NONE'; draw: number | null; protected: number | null;
                          note: string }

/** Save a market's call (Requirement 7.2): through the API's ContextBook.put. A refusal (422) throws its reason. */
export function useSaveCall() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ market, call }: { market: string; call: CallDraft }) =>
      unwrap(await api.PUT('/api/calls/{market}', { params: { path: { market } }, body: call })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['calls'] }),
  })
}

/**
 * A market's bars (Requirement 6.2-6.4): closed ones, the forming one apart. Read again every 15 s while the market is
 * open and they come from the terminal; a snapshot doesn't change.
 */
export function useBars(query: BarsQuery) {
  return useQuery({
    queryKey: queryKeys.bars(query),
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/bars/{market}', {
      signal, params: { path: { market: query.market }, query: { tf: query.tf, to: query.to, limit: query.limit } },
    })),
    refetchInterval: (q) => {
      const data = q.state.data?.data
      return data && data.source === 'TERMINAL' && data.market_open && !query.to ? 15_000 : false
    },
  })
}

/** The machine's records on a market, with their prices: the Machine and Thesis layers, and "What it sees". */
export function useMachine(market: string) {
  return useQuery({
    queryKey: queryKeys.machine(market),
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/live/markets/{market}/journal', { signal, params: { path: { market } } })),
  })
}

/** A market's calls week by week: the "Your calls" layer. */
export function useCallsHistory(market: string) {
  return useQuery({
    queryKey: queryKeys.callsHistory(market),
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/calls/history', { signal, params: { query: { market } } })),
  })
}

/** The releases over the chart's days: the Calendar layer, read only while it is on. */
export function useCalendarEvents(query: CalendarQuery | null) {
  return useQuery({
    queryKey: queryKeys.calendarEvents(query ?? { from: '', to: '', market: '' }),
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/calendar/events', { signal, params: { query: query! } })),
    enabled: query !== null,
  })
}

/**
 * AlgoMindDIS's map of a market (Requirement 8), unvalidated. The API builds it once per trading day: the first answer
 * takes seconds, the closes after it don't.
 */
export function useDis(query: DisQuery, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.dis(query),
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/dis/{market}', {
      signal, params: { path: { market: query.market }, query: { at: query.at, closes: query.closes } },
    })),
    enabled,
    // The last answer stays while the next close loads, but never another market's.
    placeholderData: (previous, last) => (last?.queryKey[1].market === query.market ? previous : undefined),
  })
}

/** Each part against its null, the demo's equity and the road (Requirement 12). */
export function useScorecard() {
  return useQuery({
    queryKey: queryKeys.scorecard,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/scorecard', { signal })),
  })
}

/** The backtest runs, newest first (Requirement 13.1). */
export function useRuns() {
  return useQuery({
    queryKey: queryKeys.runs,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/research/runs', { signal })),
  })
}

/** A run's summary, breakdowns and R series (Requirement 13.2). */
export function useRun(id: string) {
  return useQuery({
    queryKey: queryKeys.run(id),
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/research/runs/{run_id}', { signal, params: { path: { run_id: id } } })),
  })
}

/** A run's trades, page after page until the last. */
export function useRunTrades(id: string) {
  return useInfiniteQuery({
    queryKey: queryKeys.runTrades(id),
    queryFn: async ({ signal, pageParam }) => unwrap(await api.GET('/api/research/runs/{run_id}/trades', {
      signal, params: { path: { run_id: id }, query: { limit: RUN_TRADES_PAGE, cursor: pageParam } },
    })),
    initialPageParam: '0',
    getNextPageParam: (last) => (last.state === 'OK' ? last.data?.next ?? undefined : undefined),
  })
}

/** One backtest trade, for the chart's deep link (Requirement 6.8). */
export function useRunTrade(id: string | null, order: string | null) {
  return useQuery({
    queryKey: queryKeys.runTrade(id ?? '', order ?? ''),
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/research/runs/{run_id}/trades/{order_id}', {
      signal, params: { path: { run_id: id!, order_id: order! } },
    })),
    enabled: id !== null && order !== null,
  })
}

/** Two runs on the same measures (Requirement 13.3). */
export function useCompare(a: string, b: string) {
  return useQuery({
    queryKey: queryKeys.compare(a, b),
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/research/compare', { signal, params: { query: { a, b } } })),
  })
}

/** The hypotheses, with their registration (Requirement 13.4). */
export function useHypotheses() {
  return useQuery({
    queryKey: queryKeys.hypotheses,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/research/hypotheses', { signal })),
  })
}

/** The blind reads and weekly calls made in Noculus, each against its null (Requirement 14.1). */
export function useNoculus() {
  return useQuery({
    queryKey: queryKeys.noculus,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/noculus/summary', { signal })),
  })
}

export type ControlAction = 'PAUSE' | 'RESUME' | 'KILL'

/**
 * Ask the runner to pause, resume or kill (Requirement 10.4). The API writes the request; the runner obeys and
 * acknowledges it. A refusal (409: a request already waiting) throws, with the API's reason.
 */
export function useSendControl() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ action, note = null }: { action: ControlAction; note?: string | null }) =>
      unwrap(await api.POST('/api/control', { body: { action, note } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.control }),
  })
}