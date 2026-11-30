'use client'
/**
 * The Journal (frontend-suite Requirement 11): every decision with its reason, in one timeline across markets: the
 * machine's moves, intents, paper fills and exits, the bridge's decisions, the broker's events and the controls.
 *
 * Its filters live in the URL (`search`, written back through `onSearch`), so a link or a reload opens the same view.
 * The entry picked shows its chain and opens the chart at its time; the filter exports as CSV. Read-only.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'

import type { JournalEntry, JournalKind } from '@/api/client'
import { useMeta, useTimeline } from '@/api/queries'
import { Panel } from '@/ds/Panel'
import { KINDS, Timeline } from '@/ds/Timeline'

import { ChainPane, MemoryPanel } from './ChainPane'
import { apiQuery, csvHref, type JournalFilters, KIND_ORDER, parseFilters, toSearch } from './filters'

const TYPING_MS = 300

type Props = { search: string; onSearch: (search: string) => void }

function Filters({ filters, set, markets }:
  { filters: JournalFilters; set: (change: Partial<JournalFilters>) => void; markets: string[] }) {
  const id = useId()
  const [text, setText] = useState(filters.q)
  useEffect(() => setText(filters.q), [filters.q])                 // the URL changed (back, a link)
  useEffect(() => {
    if (text === filters.q) return
    const timer = setTimeout(() => set({ q: text }), TYPING_MS)
    return () => clearTimeout(timer)
  }, [text, filters.q, set])

  const toggle = (kind: JournalKind) => set({
    kinds: filters.kinds.includes(kind) ? filters.kinds.filter((k) => k !== kind) : KIND_ORDER.filter((k) => k === kind || filters.kinds.includes(k)),
  })
  const field = 'rounded-ctl border border-edge bg-panel-2 px-1.5 py-0.5 text-small text-ink'

  return (
    <div role="search" aria-label="Journal filters" className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <span className="inline-flex items-center gap-1.5">
        <label htmlFor={`${id}-market`} className="text-small text-ink-2">Market</label>
        <select id={`${id}-market`} value={filters.market ?? ''} onChange={(e) => set({ market: e.target.value || null })}
          className={field}>
          <option value="">All</option>
          {markets.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </span>
      <fieldset className="inline-flex flex-wrap items-center gap-2">
        <legend className="sr-only">Kinds</legend>
        {KIND_ORDER.map((kind) => (
          <label key={kind} className="inline-flex items-center gap-1 text-small text-ink-2">
            <input type="checkbox" checked={filters.kinds.includes(kind)} onChange={() => toggle(kind)} />
            {KINDS[kind].label}
          </label>
        ))}
      </fieldset>
      <span className="inline-flex items-center gap-1.5">
        <label htmlFor={`${id}-day`} className="text-small text-ink-2">Day (NY)</label>
        <input id={`${id}-day`} type="date" value={filters.day ?? ''} onChange={(e) => set({ day: e.target.value || null })}
          className={field} />
      </span>
      <span className="inline-flex items-center gap-1.5">
        <label htmlFor={`${id}-q`} className="text-small text-ink-2">Search</label>
        <input id={`${id}-q`} type="search" value={text} onChange={(e) => setText(e.target.value)} data-filter=""
          placeholder="why, order, ticket…" className={`${field} w-48`} />
      </span>
      {filters.order && (
        <span className="inline-flex items-center gap-1 rounded-ctl border border-edge px-1.5 py-0.5 text-small text-ink">
          Order <span className="font-num">{filters.order}</span>
          <button type="button" aria-label={`Clear the order filter ${filters.order}`} onClick={() => set({ order: null })}
            className="rounded-ctl px-1 text-ink-3 hover:text-ink">✕</button>
        </span>
      )}
    </div>
  )
}

export function Journal({ search, onSearch }: Props) {
  // The filters show a change at once, then go to the URL: the router's update comes a moment later, and a control
  // that waited for it would flick back (a checkbox unchecked until the URL catches up).
  const [filters, setFilters] = useState(() => parseFilters(search))
  const held = useRef(filters)
  useEffect(() => {                                              // the URL changed by itself: back, forward, a link
    const fromUrl = parseFilters(search)
    if (toSearch(fromUrl) !== toSearch(held.current)) {
      held.current = fromUrl
      setFilters(fromUrl)
    }
  }, [search])
  const set = useCallback((change: Partial<JournalFilters>) => {
    const next = { ...held.current, ...change }
    held.current = next
    setFilters(next)
    onSearch(toSearch(next))
  }, [onSearch])
  const query = useMemo(() => apiQuery(filters), [filters])
  const timeline = useTimeline(query)
  const meta = useMeta()

  const pages = useMemo(() => timeline.data?.pages ?? [], [timeline.data])
  const entries = useMemo(() => {
    const seen = new Set<string>()               // a refresh refetches the loaded pages: newer entries shift them
    const out: JournalEntry[] = []
    for (const page of pages) {
      for (const e of page.data?.entries ?? []) {
        if (!seen.has(e.id)) { seen.add(e.id); out.push(e) }
      }
    }
    return out
  }, [pages])
  const first = pages[0]?.data
  const total = first?.total ?? 0
  const unreadable = (first?.sources ?? []).filter((s) => s.state === 'UNREADABLE')
  const markets = useMemo(() => [...new Set([...(meta.data?.data?.markets ?? []), ...(filters.market ? [filters.market] : [])])],
    [meta.data, filters.market])
  const picked = entries.find((e) => e.id === filters.entry)
    ?? (filters.order ? entries.find((e) => e.order_id === filters.order) : undefined) ?? null

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = timeline
  const more = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  const answer = { status: timeline.status, data: pages[0], error: timeline.error }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-heading font-semibold text-ink">Journal</h1>
        <a href={csvHref(filters)} download
          className="rounded-ctl border border-edge px-2 py-0.5 text-small text-ink hover:bg-panel-2">Export CSV</a>
      </div>
      <Filters filters={filters} set={set} markets={markets} />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Panel title="Timeline" aside={first ? `${total} entries` : undefined} answer={answer}>
          {() => (
            <div className="space-y-2">
              {unreadable.map((s) => (
                <p key={s.source} className="text-small text-warn">{`Can't read ${s.source}: ${s.error ?? 'unreadable'}`}</p>
              ))}
              {entries.length === 0 ? (
                <p className="text-ink-2">No entry matches these filters.</p>
              ) : (
                <Timeline label="Journal entries" entries={entries} selected={picked?.id ?? null}
                  onSelect={(entry) => set({ entry })} onEndReached={entries.length > 500 ? more : undefined} />
              )}
              {hasNextPage && (
                <button type="button" onClick={more} disabled={isFetchingNextPage}
                  className="rounded-ctl border border-edge px-2 py-0.5 text-small text-ink hover:bg-panel-2 disabled:opacity-50">
                  {isFetchingNextPage ? 'Loading older entries…' : `Older entries (${Math.max(0, total - entries.length)} more)`}
                </button>
              )}
            </div>
          )}
        </Panel>
        <div className="space-y-4">
          <ChainPane entry={picked} />
          <MemoryPanel />
        </div>
      </div>
    </div>
  )
}
