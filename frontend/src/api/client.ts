/**
 * The Console's client of the Console API (frontend-suite Requirement 20.6, FE-D6).
 *
 * Its types are generated from the API's committed OpenAPI schema (`npm run gen:api`), so a field the API renames
 * fails the type check here. Every answer is an envelope (state, as_of, source, age_s, data, error): a NO_DATA or
 * STALE envelope is data for a panel to show, not an error. Only a refusal, a 5xx or an API that doesn't answer
 * is an error (the panel shows OFFLINE).
 */
import createClient, { type Middleware } from 'openapi-fetch'

import type { components, paths } from './schema'

export type Schemas = components['schemas']
export type StatusEnvelope = Schemas['Envelope_RunnerStatus_']
export type MetaEnvelope = Schemas['Envelope_Meta_']
export type MarketStatus = Schemas['MarketStatus']
export type RunnerStatus = Schemas['RunnerStatus']
export type LedgerEnvelope = Schemas['Envelope_BrokerBook_']
export type BrokerBook = Schemas['BrokerBook']
export type CalendarEnvelope = Schemas['Envelope_CalendarDay_']
export type CalendarDay = Schemas['CalendarDay']
export type ControlEnvelope = Schemas['Envelope_ControlState_']
export type ControlState = Schemas['ControlState']
export type SyncEvent = Schemas['SyncEvent']
export type BridgeEnvelope = Schemas['Envelope_List_BridgeDecision__']
export type BridgeDecision = Schemas['BridgeDecision']
export type AccountEnvelope = Schemas['Envelope_Account_']
export type Account = Schemas['Account']
export type LimitsEnvelope = Schemas['Envelope_Limits_']
export type Limits = Schemas['Limits']
export type BrokerTrade = Schemas['BrokerTrade']
export type PaperOnly = Schemas['PaperOnly']
export type JournalEnvelope = Schemas['Envelope_JournalPage_']
export type JournalPage = Schemas['JournalPage']
export type JournalEntry = Schemas['JournalEntry']
export type JournalKind = JournalEntry['kind']
export type JournalSource = Schemas['JournalSource']
export type ChainEnvelope = Schemas['Envelope_Chain_']
export type Chain = Schemas['Chain']
export type ChainStep = Schemas['ChainStep']
export type CallsEnvelope = Schemas['Envelope_CallsWeek_']
export type CallsWeek = Schemas['CallsWeek']
export type CallRow = Schemas['CallRow']
export type SavedCall = Schemas['SavedCall']
export type RunnerCall = Schemas['RunnerCall']
export type CallSide = SavedCall['side']
export type CallSavedEnvelope = Schemas['Envelope_CallSaved_']
export type CallsScorecardEnvelope = Schemas['Envelope_CallsScorecard_']
export type CallsScorecard = Schemas['CallsScorecard']
export type CallScore = Schemas['CallScore']
export type OthersEnvelope = Schemas['Envelope_OthersWeek_']
export type OthersWeek = Schemas['OthersWeek']
export type OtherSide = Schemas['OtherSide']
export type BarsEnvelope = Schemas['Envelope_Bars_']
export type Bars = Schemas['Bars']
export type MachineEnvelope = Schemas['Envelope_MachineRecords_']
export type MachineRecords = Schemas['MachineRecords']
export type MachineThesis = Schemas['MachineThesis']
export type CallWeek = Schemas['CallWeek']
export type CallHistoryEnvelope = Schemas['Envelope_List_CallWeek__']
export type CalendarEvent = Schemas['CalendarEvent']
export type CalendarEventsEnvelope = Schemas['Envelope_CalendarEvents_']
export type DisEnvelope = Schemas['Envelope_DisMap_']
export type DisMap = Schemas['DisMap']
export type DisRow = Schemas['DisRow']
export type DisTransition = Schemas['DisTransition']
export type DisDetail = Schemas['DisDetail']
export type DisEvidence = Schemas['DisEvidence']
export type ScorecardEnvelope = Schemas['Envelope_Scorecard_']
export type Scorecard = Schemas['Scorecard']
export type ScoreRow = Schemas['ScoreRow']
export type ScoreNull = Schemas['ScoreNull']
export type EquityCurve = Schemas['EquityCurve']
export type RoadStage = Schemas['RoadStage']
export type RunsEnvelope = Schemas['Envelope_List_RunRow__']
export type RunRow = Schemas['RunRow']
export type RunStats = Schemas['RunStats']
export type RunDetailEnvelope = Schemas['Envelope_RunDetail_']
export type RunDetail = Schemas['RunDetail']
export type RunTradesEnvelope = Schemas['Envelope_RunTrades_']
export type RunTrade = Schemas['RunTrade']
export type RunTradeEnvelope = Schemas['Envelope_RunTrade_']
export type RunCompareEnvelope = Schemas['Envelope_RunCompare_']
export type RunCompare = Schemas['RunCompare']
export type HypothesesEnvelope = Schemas['Envelope_Hypotheses_']
export type Hypothesis = Schemas['Hypothesis']
export type NoculusEnvelope = Schemas['Envelope_NoculusSummary_']
export type NoculusSummary = Schemas['NoculusSummary']
export type WeeklyJudge = Schemas['WeeklyJudge']

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** A write carries `X-Console: 1`, which the API's guard requires (Requirement 21.1). */
export function withConsoleHeader(request: Request): Request {
  if (!SAFE_METHODS.has(request.method.toUpperCase())) request.headers.set('X-Console', '1')
  return request
}

const consoleHeader: Middleware = { onRequest: ({ request }) => withConsoleHeader(request) }

/** The browser reaches the API through the Console's own origin (its /api rewrite); the server, directly. */
export function apiBase(): string {
  if (typeof window !== 'undefined') return window.location.origin
  return process.env.CONSOLE_API_URL ?? 'http://127.0.0.1:8780'
}

// `fetch` is looked up at each request, not captured once at import: a test's MSW patches it after this module loads.
export const api = createClient<paths>({ baseUrl: apiBase(), fetch: (request) => globalThis.fetch(request) })
api.use(consoleHeader)

function describe(body: unknown): string {
  if (body && typeof body === 'object') {
    const { refused, detail } = body as { refused?: string; detail?: unknown }
    if (refused) return `${refused}: ${String(detail ?? '')}`
    if (detail !== undefined) return typeof detail === 'string' ? detail : JSON.stringify(detail)
  }
  return body === undefined ? 'no body' : String(body)
}

/** An answer the API refused or failed: its status, and what it said. */
export class ApiError extends Error {
  constructor(readonly status: number, readonly body: unknown) {
    super(`the Console API answered ${status}: ${describe(body)}`)
    this.name = 'ApiError'
  }
}

/** The envelope of a successful answer, or an `ApiError`. */
export function unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (result.response.ok && result.data !== undefined) return result.data
  throw new ApiError(result.response.status, result.error)
}
