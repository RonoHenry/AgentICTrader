/**
 * The trader's clock (frontend-suite FE-D10): every time is shown in New York, where the sessions, the killzones and
 * the 17:00 trading date live. Times travel in UTC (ISO 8601) and are only formatted here. Task 474 adds the
 * trading date, the sessions and the other display zones.
 */
import { DASH } from './format'

export const NY = 'America/New_York'

const NY_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: NY, weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

/** `Tue 09:02:11`: the weekday and the time in New York. */
export function formatNy(iso: string | null | undefined, { seconds = true }: { seconds?: boolean } = {}): string {
  if (!iso) return DASH
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return DASH
  const part = Object.fromEntries(NY_TIME.formatToParts(at).map((p) => [p.type, p.value]))
  return `${part.weekday} ${part.hour}:${part.minute}${seconds ? `:${part.second}` : ''}`
}
