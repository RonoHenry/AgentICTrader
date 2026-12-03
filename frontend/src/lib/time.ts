/**
 * The trader's clock (frontend-suite FE-D10, Requirement 16.2). Times travel in UTC (ISO 8601) and are only formatted
 * here.
 * - **Event times** (the clock, the Journal, decisions, alerts, when a panel's data was written) show in the display
 *   zone: New York by default, or UTC, Nairobi (EAT) or this browser's zone (`formatTime`, `zoneLabel`).
 * - **New York always** for what is made there: the 17:00 trading date, the sessions and killzones, the engine's
 *   window, and the charts' axis (`formatNy`, `tradingDate`, `engineWindow`).
 */
import { DASH } from './format'

export const NY = 'America/New_York'

const NY_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: NY, weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

const NY_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: NY, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit',
  hourCycle: 'h23',
})
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const pad = (n: number) => String(n).padStart(2, '0')

/** The date, weekday (0 = Sunday) and time of `at` on the New York wall clock. */
export function nyParts(at: Date) {
  const p = Object.fromEntries(NY_PARTS.formatToParts(at).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, weekday: WEEKDAYS.indexOf(p.weekday), hour: Number(p.hour), minute: Number(p.minute) }
}

/**
 * The trading date `at` falls in: the day that closes at `dayOpenHour` New York, named by its close (17:00 for FX,
 * gold and DXY; 18:00 for the indices). As `agent.order_intent.trading_date` and `thesis_engine.clock` reckon it.
 */
export function tradingDate(at: Date, dayOpenHour = 17): string {
  return nyParts(new Date(at.getTime() + (24 - dayOpenHour) * 3_600_000)).date
}

/** `2026-12-02` as `Wed 2 Dec`, or `Wed 2 Dec 2026` with the year. */
export function formatTradingDate(date: string, { year = false }: { year?: boolean } = {}): string {
  const [y, m, d] = date.split('-').map(Number)
  // From the parts: en-GB puts a comma after the weekday once the year is in ("Fri, 16 Oct 2026").
  const part = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  }).formatToParts(new Date(Date.UTC(y, m - 1, d, 12))).map((p) => [p.type, p.value]))
  return `${part.weekday} ${part.day} ${part.month}${year ? ` ${part.year}` : ''}`
}

/**
 * The engine's entry window at `at` (thesis-engine TE-D6): New York hours [start, end), Monday to Friday. Says when it
 * closes, or when it next opens.
 */
export function engineWindow(at: Date, [start, end]: [number, number], weekdaysOnly = true): { open: boolean; next: string } {
  const { weekday, hour } = nyParts(at)
  const workday = (d: number) => !weekdaysOnly || (d >= 1 && d <= 5)
  if (workday(weekday) && hour >= start && hour < end) return { open: true, next: `closes ${pad(end)}:00` }
  if (workday(weekday) && hour < start) return { open: false, next: `opens ${pad(start)}:00` }
  let day = (weekday + 1) % 7
  while (!workday(day)) day = (day + 1) % 7
  return { open: false, next: `opens ${WEEKDAYS[day]} ${pad(start)}:00` }
}

type TimeOptions = { seconds?: boolean; weekday?: boolean }

function formatWith(format: Intl.DateTimeFormat, iso: string | null | undefined,
  { seconds = true, weekday = true }: TimeOptions): string {
  if (!iso) return DASH
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return DASH
  const part = Object.fromEntries(format.formatToParts(at).map((p) => [p.type, p.value]))
  return `${weekday ? `${part.weekday} ` : ''}${part.hour}:${part.minute}${seconds ? `:${part.second}` : ''}`
}

/** `Tue 09:02:11`: the weekday and the time in New York (`09:02` without either), whatever the display zone. */
export function formatNy(iso: string | null | undefined, options: TimeOptions = {}): string {
  return formatWith(NY_TIME, iso, options)
}

// ── the display zone ────────────────────────────────────────────────────────────────────────────────────────────────

export type ZoneId = 'ny' | 'utc' | 'nairobi' | 'browser'
export const ZONE_IDS: readonly ZoneId[] = ['ny', 'utc', 'nairobi', 'browser']
export const ZONE_KEY = 'ait-time-zone'
const FIXED: Record<Exclude<ZoneId, 'browser'>, { iana: string; label: string; name: string }> = {
  ny: { iana: NY, label: 'NY', name: 'New York' },
  utc: { iana: 'UTC', label: 'UTC', name: 'UTC' },
  nairobi: { iana: 'Africa/Nairobi', label: 'EAT', name: 'Nairobi (EAT)' },
}

/** This browser's own zone, `Africa/Nairobi`. */
export function browserZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

function shortName(iana: string): string {
  const part = new Intl.DateTimeFormat('en-US', { timeZone: iana, timeZoneName: 'short' }).formatToParts(new Date())
  return part.find((p) => p.type === 'timeZoneName')?.value ?? iana
}

export type Zone = { id: ZoneId; iana: string; label: string; name: string }

export function zoneOf(id: ZoneId): Zone {
  if (id !== 'browser') return { id, ...FIXED[id] }
  const iana = browserZone()
  return { id, iana, label: shortName(iana), name: `This browser (${iana})` }
}

let current: Zone = zoneOf('ny')
let currentFormat = NY_TIME

/** Set by the shell from the saved preference (and by Settings when it changes), before the screens render. */
export function setDisplayZone(id: ZoneId): void {
  current = zoneOf(id)
  currentFormat = new Intl.DateTimeFormat('en-US', {
    timeZone: current.iana, weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  })
}

export function displayZone(): Zone {
  return current
}

/** The display zone's short name, said beside a time: `NY`, `UTC`, `EAT`. */
export function zoneLabel(): string {
  return current.label
}

/** An event's time in the display zone: `Tue 09:02:11` (New York by default). */
export function formatTime(iso: string | null | undefined, options: TimeOptions = {}): string {
  return formatWith(currentFormat, iso, options)
}
