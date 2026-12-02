'use client'
/**
 * The Map (frontend-suite Requirement 8): AlgoMindDIS's map of a market, from the API's own D1 bars.
 *
 * - **Unvalidated, on every view** (Requirement 8.3, 2.5): v1 failed H-AE and H-AF and v2 is untested. The band says
 *   so whatever the API answers, with the API's own account of the tests once it has one.
 * - **The strip** of D1 closes over the window (20 to 250 closes) up to the last close, with the changes listed.
 * - **The card** at the close picked (`at` in the URL; default the last close). The strip keeps its window while the
 *   card reads the close picked: the API reads a close as of that close, with nothing after it.
 * - **"Open on chart"** opens Charts at that close on D1 with the map layer on.
 *
 * The API builds the map once per trading day, which takes seconds on the first ask: the panels wait 30 s before
 * they say OFFLINE.
 */
import Link from 'next/link'
import { useMemo } from 'react'

import { useDis, useMeta } from '@/api/queries'
import { wallSeconds } from '@/charts/wall'
import { Panel } from '@/ds/Panel'
import { Tag } from '@/ds/Tag'
import { closeDate } from '@/lib/days'
import { cn } from '@/lib/utils'

import { Card } from './Card'
import { Changes, Strip } from './Strip'

export const WINDOWS = [20, 60, 120, 250] as const
const DEFAULT_CLOSES = 60
const FIRST_BUILD_MS = 30_000
/** Said before the API answers, and when it can't: the same tests the API names. */
const FAILED = 'AlgoMindDIS failed its tests (H-AE, H-AF): v1\'s sides reached their draw no more often than random '
  + 'starts at the same distances; v2 is untested. Shown to watch, not to trade.'

type View = { at: string | null; closes: number }

export function parseView(search: string): View {
  const p = new URLSearchParams(search)
  const at = p.get('at')
  const closes = Number(p.get('closes'))
  return { at: at && !Number.isNaN(Date.parse(at)) ? at : null,
           closes: (WINDOWS as readonly number[]).includes(closes) ? closes : DEFAULT_CLOSES }
}

function toSearch(v: View): string {
  const p = new URLSearchParams()
  if (v.at) p.set('at', v.at)
  if (v.closes !== DEFAULT_CLOSES) p.set('closes', String(v.closes))
  return p.toString()
}

export function chartLink(market: string, closeAt: string): string {
  return `/charts/${encodeURIComponent(market)}?${new URLSearchParams({ tf: 'D1', at: closeAt, map: 'on' }).toString()}`
}

function Band({ tested }: { tested: string | null }) {
  return (
    <div role="note" aria-label="Unvalidated"
      className="flex flex-wrap items-start gap-2 rounded-panel border border-warn bg-warn-soft px-3 py-2 text-small text-ink">
      <Tag tone="warn">UNVALIDATED</Tag>
      <span className="min-w-0 flex-1">{(tested ?? FAILED).replace(/^UNVALIDATED:\s*/, '')}</span>
    </div>
  )
}

type Props = { market: string; search: string; onSearch: (search: string) => void; onMarket: (market: string) => void }

export function MarketMap({ market, search, onSearch, onMarket }: Props) {
  const view = parseView(search)
  const { at, closes } = view
  const meta = useMeta()
  const digits = meta.data?.data?.digits[market] ?? 5
  const markets = useMemo(() => [...new Set([...(meta.data?.data?.markets ?? []), market])], [meta.data, market])
  const strip = useDis({ market, closes })
  const picked = useDis({ market, at: at ?? undefined, closes: 1 }, { enabled: at !== null })
  const card = at ? picked : strip
  const map = strip.data?.state === 'OK' ? strip.data.data ?? null : null
  const detail = card.data?.state === 'OK' ? card.data.data?.detail ?? null : null
  const tested = (card.data?.data ?? map)?.tested ?? null
  const selected = at ? (map?.rows.find((r) => r.close_at === at || wallSeconds(r.close_at) === wallSeconds(at))?.close ?? null)
                      : map?.at ?? null

  const set = (change: Partial<View>) => onSearch(toSearch({ ...view, ...change }))
  const chip = (on: boolean) => cn('rounded-ctl border px-2 py-0.5 text-small font-num',
    on ? 'border-agent bg-agent-soft text-ink' : 'border-line-2 text-ink-2 hover:text-ink')

  return (
    <div className="space-y-3">
      <h1 className="text-heading font-semibold text-ink">Map · {market}</h1>
      <Band tested={tested} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="inline-flex items-center gap-1.5 text-small text-ink-2">
          Market
          <select value={market} onChange={(e) => onMarket(e.target.value)}
            className="rounded-ctl border border-edge bg-panel-2 px-1.5 py-0.5 font-num text-small text-ink">
            {markets.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <div role="group" aria-label="Window" className="flex gap-1">
          {WINDOWS.map((n) => (
            <button key={n} type="button" aria-pressed={closes === n} aria-label={`${n} closes`} className={chip(closes === n)}
              onClick={() => set({ closes: n })}>{n}</button>
          ))}
        </div>
        {at && <button type="button" className={chip(false)} onClick={() => set({ at: null })}>Go to the last close</button>}
        {detail && (
          <Link href={chartLink(market, detail.close_at)} className={chip(false)}>Open on chart</Link>
        )}
        {map && (
          <span className="text-small text-ink-2">
            AlgoMindDIS {map.version} on {map.days} trading days from {map.first_day ?? '—'}
          </span>
        )}
      </div>

      <Panel title="D1 closes" answer={strip} offlineAfterMs={FIRST_BUILD_MS}>
        {(m) => (
          <div className="space-y-3">
            <Strip rows={m.rows} selected={selected} onPick={(r) => set({ at: r.close_at })} />
            <Changes transitions={m.transitions} onPick={(closeAt) => set({ at: closeAt })} />
          </div>
        )}
      </Panel>

      <Panel title={detail ? `At the close of ${closeDate(detail.close)}` : 'At the close'} answer={card}
        offlineAfterMs={FIRST_BUILD_MS}>
        {(m) => (m.detail ? <Card d={m.detail} digits={digits} />
          : <p className="text-ink-2">No D1 close read by then: the map starts on {m.first_day ?? 'its first day'}.</p>)}
      </Panel>
    </div>
  )
}
