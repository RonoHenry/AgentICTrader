/** Trading days as the trader reads them: `Mon 30 Nov 2026`. */
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A D1 close (New York wall seconds) as its trading day. */
export function closeDate(wall: number): string {
  const d = new Date(wall * 1000)
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

/** A trading date (`2026-11-30`) the same way. */
export function tradingDate(iso: string): string {
  return closeDate(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 1000)
}
