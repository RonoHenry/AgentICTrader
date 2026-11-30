/** The Compass's dates, on the New York clock (frontend-suite FE-D10). */
const DAY_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/New_York', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  hourCycle: 'h23',
})

/** `Sun 6 Dec 17:00`: built from the parts, since en-GB puts commas between some of them. */
export function formatNyDayTime(iso: string): string {
  const p = Object.fromEntries(DAY_TIME.formatToParts(new Date(iso)).map((x) => [x.type, x.value]))
  return `${p.weekday} ${p.day} ${p.month} ${p.hour}:${p.minute}`
}

/** The Monday `days` away from `week` (YYYY-MM-DD). */
export function shiftWeek(week: string, days: number): string {
  const [y, m, d] = week.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}
