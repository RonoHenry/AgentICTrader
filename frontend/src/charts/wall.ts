/**
 * The chart's axis (frontend-suite FE-D10, Requirement 6.2): New York wall-clock seconds, read as if they were UTC, the
 * way the API sends the bars (Noculus's `wall_seconds`). Lightweight Charts draws them as given, so its axis reads New
 * York time. Every event the layers place is converted the same way.
 */
const NY_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  second: '2-digit', hourCycle: 'h23',
})

/** A UTC instant (ISO) as New York wall seconds. */
export function wallSeconds(iso: string | Date): number {
  const at = iso instanceof Date ? iso : new Date(iso)
  const p = Object.fromEntries(NY_PARTS.formatToParts(at).map((x) => [x.type, x.value]))
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) / 1000
}

/** A wall second as the trader reads it: `Tue 1 Dec 09:05`. */
export function formatWall(wall: number, { date = true }: { date?: boolean } = {}): string {
  const d = new Date(wall * 1000)
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]
  const hm = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
  return date ? `${day} ${d.getUTCDate()} ${month} ${hm}` : `${day} ${hm}`
}

/** The New York date of a wall second: `2026-12-01`. */
export function wallDate(wall: number): string {
  return new Date(wall * 1000).toISOString().slice(0, 10)
}
