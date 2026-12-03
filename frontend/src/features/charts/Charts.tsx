'use client'
/**
 * Charts (frontend-suite Requirement 6): a market's candles with what the machine saw and did.
 *
 * - **The URL** holds the market (the path), the timeframe, and the deep link: `at` and `order` (a Journal row), or
 *   `at`, `run` and `trade` (a backtest trade), centre the chart on that time with that trade's marks.
 * - **The style** (TradingView, Mono, Color) is kept in this browser.
 * - **The layers** switch on and off: Machine, Thesis, Your calls, Killzones, Calendar (off until asked), Broker, and
 *   Map (AlgoMindDIS, unvalidated: off until asked, or `map=on` from the Map). No layer receives the forming bar.
 * - **"What it sees"** follows the crosshair, else now.
 * - **The text alternative** is the one-line summary and the markers as a table.
 */
import { useMemo, useState } from 'react'

import { useBars, useCalendarEvents, useCallsHistory, useDis, useLedger, useMachine, useMeta, useRunTrade } from '@/api/queries'
import {
  backtestLayer, brokerLayer, calendarLayer, callsLayer, closedBars, combine, EMPTY, killzonesLayer, LAYERS, type LayerId,
  type LayerOutput, machineLayer, mapLayer, thesisLayer,
} from '@/charts/layers'
import { LazyChartPane } from '@/charts/LazyChartPane'
import { CHART_STYLES, useChartStyle } from '@/charts/styles'
import { chartSummary } from '@/charts/summary'
import { formatWall, wallDate, wallSeconds } from '@/charts/wall'
import { Panel } from '@/ds/Panel'
import { Tag } from '@/ds/Tag'
import { useNow } from '@/lib/useNow'
import { cn } from '@/lib/utils'

import { WhatItSees } from './WhatItSees'

export const TIMEFRAMES = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1', 'W1', 'MN'] as const
type Tf = (typeof TIMEFRAMES)[number]
const SPAN: Record<Tf, number> = { M1: 60, M5: 300, M15: 900, H1: 3600, H4: 14_400, D1: 86_400, W1: 604_800, MN: 2_678_400 }
const LIMITS: Partial<Record<Tf, number>> = { D1: 400, W1: 160, MN: 60 }
const LAYER_LABEL = Object.fromEntries(LAYERS.map((l) => [l.id, l.label])) as Record<LayerId, string>
/** The closes the map layer reads: a D1 chart's 400 candles. */
const MAP_CLOSES = 400
const UNVALIDATED_MAP = 'The map layer is AlgoMindDIS: it failed its tests (H-AE, H-AF). Shown to watch, not to trade.'

type View = { tf: Tf; at: string | null; order: string | null; limit: number | null; map: boolean; run: string | null;
              trade: string | null }

export function parseView(search: string): View {
  const p = new URLSearchParams(search)
  const tf = (TIMEFRAMES as readonly string[]).includes(p.get('tf') ?? '') ? (p.get('tf') as Tf) : 'H1'
  const at = p.get('at')
  const limit = Number(p.get('limit'))
  return { tf, at: at && !Number.isNaN(Date.parse(at)) ? at : null, order: p.get('order') || null,
           limit: Number.isInteger(limit) && limit > 0 ? Math.min(limit, 10_000) : null, map: p.get('map') === 'on',
           run: p.get('run') || null, trade: p.get('trade') || null }
}

function toSearch(v: View): string {
  const p = new URLSearchParams({ tf: v.tf })
  if (v.at) p.set('at', v.at)
  if (v.order) p.set('order', v.order)
  if (v.limit) p.set('limit', String(v.limit))
  if (v.map) p.set('map', 'on')
  if (v.run && v.trade) { p.set('run', v.run); p.set('trade', v.trade) }
  return p.toString()
}

/** Bars read up to half a chart past the time asked (or now), so the time asked sits in the middle. */
function around(at: string, tf: Tf, limit: number | null, now: Date | null): string {
  const half = ((limit ?? LIMITS[tf] ?? 700) / 2) * SPAN[tf] * 1000
  const until = Date.parse(at) + half
  return new Date(now ? Math.min(until, now.getTime()) : until).toISOString()
}

type Props = { market: string; search: string; onSearch: (search: string) => void; onMarket: (market: string) => void; now?: Date }

export function Charts({ market, search, onSearch, onMarket, now }: Props) {
  const view = parseView(search)
  const { tf, at, order, limit } = view
  const mounted = useNow(30_000)
  const clock = now ?? mounted
  const [style, setStyle] = useChartStyle()
  const [enabled, setEnabled] = useState<Record<LayerId, boolean>>(
    () => ({ ...(Object.fromEntries(LAYERS.map((l) => [l.id, l.on])) as Record<LayerId, boolean>), map: view.map }))
  const [hover, setHover] = useState<number | null>(null)
  const [table, setTable] = useState(false)

  const meta = useMeta()
  const digits = meta.data?.data?.digits[market] ?? 5
  const markets = useMemo(() => [...new Set([...(meta.data?.data?.markets ?? []), market])], [meta.data, market])
  const to = at ? around(at, tf, limit, clock) : undefined
  const bars = useBars({ market, tf, to, limit: limit ?? undefined })
  const machine = useMachine(market)
  const calls = useCallsHistory(market)
  const ledger = useLedger()
  const data = bars.data?.state === 'OK' || bars.data?.state === 'STALE' ? bars.data.data : null
  const closed = useMemo(() => (data ? closedBars(data.bars, data.forming ?? null, tf) : null), [data, tf])
  const first = closed?.times[0]
  const last = closed?.times.at(-1)
  const calendar = useCalendarEvents(enabled.calendar && first !== undefined && last !== undefined
    ? { from: wallDate(first), to: wallDate(last), market } : null)
  const records = machine.data?.state === 'OK' ? machine.data.data ?? null : null
  // The map to the chart's end, not to the close a link opened: each read draws only from its own close on.
  const dis = useDis({ market, at: to, closes: MAP_CLOSES }, { enabled: enabled.map })
  const backtest = useRunTrade(view.run && view.trade ? view.run : null, view.run && view.trade ? view.trade : null)
  const btTrade = backtest.data?.state === 'OK' ? backtest.data.data ?? null : null
  const disMap = dis.data?.state === 'OK' ? dis.data.data ?? null : null

  const outputs = useMemo((): Partial<Record<LayerId, LayerOutput>> => {
    if (!closed) return {}
    return {
      machine: records ? machineLayer(records, closed, { focus: order }) : EMPTY,
      thesis: records ? thesisLayer(records.theses, closed) : EMPTY,
      calls: calls.data?.data ? callsLayer(calls.data.data, closed) : EMPTY,
      killzones: killzonesLayer(closed, tf),
      calendar: calendar.data?.data ? calendarLayer(calendar.data.data.events, closed) : EMPTY,
      broker: ledger.data?.data ? brokerLayer(ledger.data.data.trades, market, closed) : EMPTY,
      map: disMap ? mapLayer(disMap, closed) : EMPTY,
      backtest: btTrade && view.run ? backtestLayer(btTrade, view.run, closed) : EMPTY,
    }
  }, [closed, records, order, calls.data, tf, calendar.data, ledger.data, market, disMap, btTrade, view.run])
  const layers = useMemo(() => combine(outputs, enabled), [outputs, enabled])
  const focusAt = at ? wallSeconds(at) : null
  const summary = data ? chartSummary(data, layers.markers, digits) : ''

  const set = (change: Partial<View>) => onSearch(toSearch({ ...view, ...change }))
  // The map is kept in the URL, so the Map's link and a reload keep it; the other layers are this view's own.
  const toggle = (id: LayerId) => {
    setEnabled((e) => ({ ...e, [id]: !e[id] }))
    if (id === 'map') set({ map: !enabled.map })
  }
  const chip = (on: boolean) => cn('rounded-ctl border px-2 py-0.5 text-small font-num',
    on ? 'border-agent bg-agent-soft text-ink' : 'border-line-2 text-ink-2 hover:text-ink')

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="sr-only">Charts · {market}</h1>
        <label className="inline-flex items-center gap-1.5 text-small text-ink-2">
          Market
          <select value={market} onChange={(e) => onMarket(e.target.value)}
            className="rounded-ctl border border-edge bg-panel-2 px-1.5 py-0.5 font-num text-small text-ink">
            {markets.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <div role="group" aria-label="Timeframe" className="flex gap-1">
          {TIMEFRAMES.map((t) => (
            <button key={t} type="button" aria-pressed={tf === t} className={chip(tf === t)} onClick={() => set({ tf: t })}>{t}</button>
          ))}
        </div>
        <div role="group" aria-label="Chart style" className="flex gap-1">
          {CHART_STYLES.map((s) => (
            <button key={s.id} type="button" aria-pressed={style === s.id} className={chip(style === s.id)}
              onClick={() => setStyle(s.id)}>{s.label}</button>
          ))}
        </div>
        <fieldset className="flex flex-wrap items-center gap-2">
          <legend className="sr-only">Layers</legend>
          {LAYERS.filter((l) => l.id !== 'backtest' || (view.run && view.trade)).map((l) => (
            <label key={l.id} className="inline-flex items-center gap-1 text-small text-ink-2">
              <input type="checkbox" checked={enabled[l.id]} onChange={() => toggle(l.id)} />
              {l.label}
            </label>
          ))}
          {enabled.map && (
            <span data-testid="map-unvalidated" title={UNVALIDATED_MAP}>
              <Tag tone="warn">UNVALIDATED</Tag>
              <span className="sr-only">: {UNVALIDATED_MAP}</span>
            </span>
          )}
        </fieldset>
        {data && (
          <span className="flex items-center gap-1.5">
            <span data-testid="chart-source" className="font-num text-small text-ink-2"
              title={data.source === 'TERMINAL' ? 'the MT5 terminal' : 'a recorded snapshot: the terminal isn\'t answering'}>
              {data.source === 'TERMINAL' ? 'TERMINAL' : `SNAPSHOT ${data.snapshot ?? ''}`}
            </span>
            {!data.market_open && <Tag tone="muted">{data.note ?? 'market closed'}</Tag>}
          </span>
        )}
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <Panel title={`${market} · ${tf}`} answer={bars} dimStale={false}>
          {(b) => (
            <div className="space-y-2">
              <LazyChartPane bars={b.bars} forming={b.forming ?? null} layers={layers} style={style} digits={digits} tf={tf}
                focusAt={focusAt} onCrosshair={setHover} label={`${market} ${tf} chart`} describedBy="chart-summary" />
              <p id="chart-summary" className="text-small text-ink-2">{summary}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={chip(false)} onClick={() => set({ at: null, order: null, run: null, trade: null })}>
                  Go to now
                </button>
                <button type="button" className={chip(table)} aria-expanded={table} onClick={() => setTable((t) => !t)}>
                  Markers as a table
                </button>
              </div>
              {table && (
                <table aria-label="Markers" className="w-full border-collapse text-small">
                  <thead>
                    <tr>{['Time (NY)', 'Layer', 'Mark', 'Details'].map((h) => (
                      <th key={h} scope="col" className="border-b border-line px-2 py-1 text-left text-label uppercase text-ink-3">{h}</th>
                    ))}</tr>
                  </thead>
                  <tbody>
                    {layers.markers.map((m) => (
                      <tr key={m.id} className={cn('border-b border-line', m.focus && 'bg-agent-soft')}>
                        <td className="px-2 py-1 font-num text-ink">{formatWall(m.time)}</td>
                        <td className="px-2 py-1 text-ink-2">{LAYER_LABEL[m.layer]}</td>
                        <td className="px-2 py-1 text-ink">{m.text}</td>
                        <td className="px-2 py-1 text-ink-2">{m.title}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </Panel>
        <WhatItSees records={records} missing={machine.data?.state === 'NO_DATA' ? machine.data.error ?? null : null}
          markers={layers.markers} hover={hover} span={SPAN[tf]} now={clock ? wallSeconds(clock) : 0} end={closed?.end ?? null}
          digits={digits} />
      </div>
    </div>
  )
}
