/**
 * The Journal's filters (frontend-suite Requirements 11.2, 1.5): they live in the URL, so a link or a reload opens the
 * same view, and the Command screen's alerts link straight to an order or a market. The same filters ask the API,
 * name the CSV and, for the entry picked, open the chart at its time (Requirement 6.8).
 */
import type { JournalEntry, JournalKind } from '@/api/client'
import type { ChainQuery, JournalQuery } from '@/api/queries'

/** The kinds, in the order the filter lists them, with the word the screen uses for each. */
export const KIND_ORDER: readonly JournalKind[] = ['transition', 'intent', 'fill', 'exit', 'bridge', 'broker', 'control', 'call']

export type JournalFilters = {
  market: string | null
  kinds: JournalKind[]
  day: string | null          // a New York calendar day, YYYY-MM-DD
  q: string
  order: string | null        // one order's entries (an alert's link)
  entry: string | null        // the entry picked: its chain shows
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

export function parseFilters(search: string): JournalFilters {
  const p = new URLSearchParams(search)
  const asked = (p.get('kind') ?? '').split(',').map((k) => k.trim())
  const day = p.get('day')
  return {
    market: p.get('market')?.toUpperCase() || null,
    kinds: KIND_ORDER.filter((k) => asked.includes(k)),
    day: day && DAY.test(day) ? day : null,
    q: p.get('q') ?? '',
    order: p.get('order') || null,
    entry: p.get('entry') || null,
  }
}

/** `key=value&…` in one order, commas kept readable, the empty left out. */
function encode(pairs: [string, string | null | undefined][]): string {
  return pairs.filter((pair): pair is [string, string] => Boolean(pair[1]))
    .map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%2C/g, ',')}`).join('&')
}

function pairs(f: JournalFilters): [string, string | null][] {
  return [['market', f.market], ['kind', f.kinds.join(',') || null], ['day', f.day], ['q', f.q.trim() || null],
          ['order', f.order]]
}

export function toSearch(f: JournalFilters): string {
  return encode([...pairs(f), ['entry', f.entry]])
}

export function apiQuery(f: JournalFilters): JournalQuery {
  return Object.fromEntries(pairs(f).filter(([, v]) => v)) as JournalQuery
}

export function csvHref(f: JournalFilters): string {
  const query = encode(pairs(f))
  return `/api/journal.csv${query ? `?${query}` : ''}`
}

/** The chart at the entry's time, with its order's marks; none for an entry without a market (a control action). */
export function chartHref(entry: JournalEntry): string | null {
  if (!entry.market) return null
  const query = new URLSearchParams({ at: entry.at, ...(entry.order_id ? { order: entry.order_id } : {}) })
  return `/charts/${encodeURIComponent(entry.market)}?${query.toString()}`
}

/** What the entry's chain is asked by; none without a market. */
export function chainQuery(entry: JournalEntry): ChainQuery | null {
  if (!entry.market || !(entry.order_id || entry.thesis_id)) return null
  return {
    market: entry.market,
    ...(entry.order_id ? { order: entry.order_id } : {}),
    ...(entry.thesis_id ? { thesis: entry.thesis_id } : {}),
    at: entry.at,
  }
}
