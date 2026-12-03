/**
 * The Charts screen (frontend-suite task 486, Requirements 6.1-6.8, 18.4): the toolbar, the layers switched on and off,
 * "What it sees" at the crosshair and at now, the deep link, the markers as a table and the one-line summary.
 *
 * Lightweight Charts can't draw in jsdom, so these tests swap the chart for a stand-in showing what it was given; the
 * e2e test draws the real one.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LayerOutput } from '@/charts/layers/types'
import { candleTokens, chartScope } from '@/charts/styles'
import { expectAccessible } from '@/test/axe'
import { okBars, okCalendarEvents, okCallsHistory, okDis, okLedger, okMachine, okMeta, RUN_TRADE, RUNS, WALL } from '@/test/fixtures'
import { withQuery } from '@/test/render'
import { server } from '@/test/server'

import { Charts } from './Charts'

type Given = { bars: unknown[]; forming: { time: number } | null; layers: LayerOutput; style: string; focusAt: number | null;
               onCrosshair: (t: number | null) => void }
let given: Given | null = null
vi.mock('@/charts/LazyChartPane', () => ({
  LazyChartPane: (props: Given) => {
    given = props
    return (
      <div data-testid="chart" data-style={props.style} data-focus={props.focusAt ?? ''}>
        <button type="button" onClick={() => props.onCrosshair(WALL('2026-12-01 04:00'))}>hover 04:00</button>
        <button type="button" onClick={() => props.onCrosshair(null)}>leave the chart</button>
      </div>
    )
  },
}))

const NOW = new Date('2026-12-01T15:00:00Z')                          // 10:00 New York: the 10:00 bar has just opened
let asked: string[] = []

beforeEach(() => {
  asked = []
  given = null
  const log = (url: string) => { asked.push(url.replace(/^https?:\/\/[^/]+/, '')) }
  server.use(
    http.get('/api/meta', () => HttpResponse.json(okMeta)),
    http.get('/api/bars/:market', ({ request }) => { log(request.url); return HttpResponse.json(okBars) }),
    http.get('/api/live/markets/:market/journal', ({ request }) => { log(request.url); return HttpResponse.json(okMachine) }),
    http.get('/api/calls/history', ({ request }) => { log(request.url); return HttpResponse.json(okCallsHistory) }),
    http.get('/api/calendar/events', ({ request }) => { log(request.url); return HttpResponse.json(okCalendarEvents) }),
    http.get('/api/hands/ledger', () => HttpResponse.json(okLedger)),
    http.get('/api/dis/:market', ({ request }) => { log(decodeURIComponent(request.url)); return HttpResponse.json(okDis) }),
    http.get('/api/research/runs/:run/trades/:order', ({ request }) => {
      log(request.url)
      return HttpResponse.json({ state: 'OK', as_of: '2026-12-02T12:00:00Z', source: 'data/backtests/x/journal.csv',
                                 age_s: 0, error: null, data: RUN_TRADE })
    }),
  )
})

afterEach(() => localStorage.clear())

function charts(initial = '', market = 'XAUUSD') {
  const spy = vi.fn()
  const onMarket = vi.fn()
  function Harness() {
    const [search, setSearch] = useState(initial)
    return <Charts market={market} search={search} onSearch={(next) => { spy(next); setSearch(next) }} onMarket={onMarket} now={NOW} />
  }
  const Wrapper = withQuery()
  const view = render(<Wrapper><Harness /></Wrapper>)
  return { spy, onMarket, ...view }
}

const sees = () => screen.getByRole('region', { name: 'What it sees' })
const ready = () => waitFor(() => expect(given?.layers.markers.length).toBeGreaterThan(0))

describe('the styles', () => {
  it('draw TradingView and Mono with the candle tokens and Color with long and short, TradingView in its own scope', () => {
    expect(candleTokens('tv')).toEqual({ up: 'c-up', down: 'c-dn', upBorder: 'c-up-b', downBorder: 'c-dn-b' })
    expect(candleTokens('mono').up).toBe('c-up')
    expect(candleTokens('color')).toEqual({ up: 'long', down: 'short', upBorder: 'long', downBorder: 'short' })
    expect(chartScope('tv')).toEqual({ 'data-chart': 'tv' })
    expect(chartScope('mono')).toEqual({})
  })
})

describe('the toolbar', () => {
  it('has the timeframes in the URL, the style kept in this browser, and the source named', async () => {
    const user = userEvent.setup()
    const { spy } = charts()
    expect(await screen.findByRole('button', { name: 'H1' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'M15' }))
    expect(spy).toHaveBeenLastCalledWith('tf=M15')
    await waitFor(() => expect(asked.some((u) => u.startsWith('/api/bars/XAUUSD?tf=M15'))).toBe(true))
    expect(screen.getByTestId('chart')).toHaveAttribute('data-style', 'tv')
    await user.click(screen.getByRole('button', { name: 'Mono' }))
    expect(screen.getByTestId('chart')).toHaveAttribute('data-style', 'mono')
    expect(localStorage.getItem('ait-chart-style')).toBe('mono')
    expect(screen.getByTestId('chart-source')).toHaveTextContent('SNAPSHOT mt5-m1-2026-11b')
  })

  it('opens another market', async () => {
    const user = userEvent.setup()
    const { onMarket } = charts()
    await screen.findByRole('option', { name: 'EURUSD' })                         // the markets come from /api/meta
    await user.selectOptions(screen.getByRole('combobox', { name: 'Market' }), 'EURUSD')
    expect(onMarket).toHaveBeenCalledWith('EURUSD')
  })

  it('switches each layer, the calendar off until asked', async () => {
    const user = userEvent.setup()
    charts()
    await ready()
    expect(asked.some((u) => u.startsWith('/api/calendar/events'))).toBe(false)
    expect(given!.layers.markers.some((m) => m.layer === 'machine')).toBe(true)
    await user.click(screen.getByRole('checkbox', { name: 'Machine' }))
    expect(given!.layers.markers.some((m) => m.layer === 'machine')).toBe(false)
    await user.click(screen.getByRole('checkbox', { name: 'Calendar' }))
    await waitFor(() => expect(given!.layers.markers.some((m) => m.layer === 'calendar')).toBe(true))
    expect(asked.find((u) => u.startsWith('/api/calendar/events'))).toBe('/api/calendar/events?from=2026-12-01&to=2026-12-01&market=XAUUSD')
  })
})

describe('the map layer', () => {
  it('is off until asked; then AlgoMindDIS draws its draw and protected level, marked UNVALIDATED', async () => {
    const user = userEvent.setup()
    const { spy } = charts()
    await ready()
    expect(asked.some((u) => u.startsWith('/api/dis'))).toBe(false)
    expect(screen.queryByTestId('map-unvalidated')).toBeNull()
    await user.click(screen.getByRole('checkbox', { name: 'Map' }))
    await waitFor(() => expect(given!.layers.segments.some((s) => s.layer === 'map')).toBe(true))
    expect(given!.layers.segments.filter((s) => s.layer === 'map').map((s) => [s.price, s.label]))
      .toEqual([[2712.4, 'DIS draw · unvalidated'], [2655, 'DIS protected · unvalidated']])
    expect(screen.getByTestId('map-unvalidated')).toHaveTextContent(/UNVALIDATED/)
    expect(screen.getByTestId('map-unvalidated')).toHaveAttribute('title', expect.stringMatching(/H-AE.*H-AF/))
    expect(spy).toHaveBeenLastCalledWith('tf=H1&map=on')
    expect(asked.find((u) => u.startsWith('/api/dis'))).toBe('/api/dis/XAUUSD?closes=400')
  })

  it("is on from the Map's link, read to the chart's end: each read draws only from its own close on", async () => {
    charts('tf=D1&at=2026-11-30T22:00:00Z&map=on')
    await waitFor(() => expect(asked.some((u) => u.startsWith('/api/dis/XAUUSD'))).toBe(true))
    // The chart runs half a chart past the close opened, here to now: so does the map.
    expect(asked.find((u) => u.startsWith('/api/dis'))).toBe(`/api/dis/XAUUSD?at=${NOW.toISOString()}&closes=400`)
    expect(screen.getByRole('checkbox', { name: 'Map' })).toBeChecked()
  })
})

describe('a backtest trade', () => {
  it('opens at its fill with its fill, exit, entry, stop and target, from the run it came from', async () => {
    charts(`tf=H1&at=2026-12-01T13:35:00Z&run=${RUNS.a}&trade=sim-000002`)
    await waitFor(() => expect(given?.layers.markers.some((m) => m.layer === 'backtest')).toBe(true))
    expect(asked).toContain(`/api/research/runs/${RUNS.a}/trades/sim-000002`)
    expect(given!.layers.markers.filter((m) => m.layer === 'backtest').map((m) => m.text)).toEqual(['fill 2684.2', 'exit TP +2.96R'])
    expect(given!.layers.lines.filter((l) => l.layer === 'backtest').map((l) => l.title))
      .toEqual(['Entry sim-000002', 'Stop sim-000002', 'Target sim-000002'])
    expect(given!.focusAt).toBe(WALL('2026-12-01 08:35'))
    expect(screen.getByRole('checkbox', { name: 'Backtest trade' })).toBeChecked()
  })

  it('has no backtest switch without a backtest trade', async () => {
    charts()
    await ready()
    expect(screen.queryByRole('checkbox', { name: 'Backtest trade' })).toBeNull()
    expect(asked.some((u) => u.startsWith('/api/research'))).toBe(false)
  })
})

describe('the chart', () => {
  it('gets the closed bars and the forming one apart; no layer draws in the forming bar', async () => {
    charts()
    await ready()
    expect(given!.bars).toHaveLength(7)
    expect(given!.forming?.time).toBe(WALL('2026-12-01 10:00'))
    expect(given!.layers.markers.every((m) => m.time < WALL('2026-12-01 10:00'))).toBe(true)
    expect(given!.layers.segments.map((s) => s.label)).toEqual(['draw', 'protected', 'your draw', 'your protected'])
    expect(given!.layers.lines.map((l) => l.title)).toEqual(['Entry o1', 'Stop o1', 'Target o1'])
  })

  it('says what it shows in one line', async () => {
    charts()
    await ready()
    expect(screen.getByText(/^XAUUSD H1: 7 closed candles from Tue 1 Dec 03:00 to Tue 1 Dec 09:00 NY, the last one forming, last close 2687\.000, from the snapshot mt5-m1-2026-11b; marks: 5 machine, 1 broker\.$/))
      .toBeInTheDocument()
  })
})

describe('what it sees', () => {
  it('shows the machine now: its state, reason, thesis and level', async () => {
    charts()
    await ready()
    const panel = sees()
    expect(panel).toHaveTextContent(/now/)
    expect(panel).toHaveTextContent('IN TRADE')
    expect(panel).toHaveTextContent('M1 CISD: a market order')
    expect(panel).toHaveTextContent(/BULLISH.*draw 2712\.400.*protected 2655\.000/)
    expect(panel).toHaveTextContent('H1 FVG 2684.000-2688.500')
    expect(panel).not.toHaveTextContent('in the forming hour')                  // 10:20: after now
  })

  it('follows the crosshair: what it saw by the bar\'s close, and the marks on the bar with their reasons', async () => {
    const user = userEvent.setup()
    charts()
    await ready()
    await user.click(screen.getByRole('button', { name: 'hover 04:00' }))
    const panel = sees()
    expect(panel).toHaveTextContent(/at Tue 1 Dec 04:00 NY/)
    expect(panel).toHaveTextContent('AT LEVEL')
    expect(within(panel).getByRole('list', { name: 'Marks on this bar' })).toHaveTextContent('THESIS → AT_LEVEL: price reached the H1 FVG')
    await user.click(screen.getByRole('button', { name: 'leave the chart' }))
    expect(sees()).toHaveTextContent(/now/)
  })
})

describe('what it sees on a chart of the past', () => {
  it("is what it saw by the chart's end, said so, and never FLAT beside a live state", async () => {
    const later = { ...okMachine, data: { ...okMachine.data!, theses: [{ ...okMachine.data!.theses[0], until: '2026-12-01T13:00:00Z' }] } }
    server.use(http.get('/api/live/markets/:market/journal', () => HttpResponse.json(later)))
    const Wrapper = withQuery()
    render(<Wrapper><Charts market="XAUUSD" search="" onSearch={vi.fn()} onMarket={vi.fn()} now={new Date('2027-03-01T12:00:00Z')} /></Wrapper>)
    await ready()
    const panel = sees()
    expect(panel).toHaveTextContent(/at the chart's end \(Tue 1 Dec 10:00 NY\)/)
    expect(panel).toHaveTextContent('IN TRADE')                                  // not the 10:20 move: past the chart
    expect(panel).toHaveTextContent('its thesis has ended')
    expect(panel).not.toHaveTextContent('FLAT')
  })
})

describe('the deep link', () => {
  it('centres on the time asked with that trade\'s marks, and Go to now lets go', async () => {
    const user = userEvent.setup()
    const { spy } = charts('tf=M15&at=2026-12-01T12:34:00Z&order=o1')
    await ready()
    expect(screen.getByTestId('chart')).toHaveAttribute('data-focus', String(WALL('2026-12-01 07:34')))
    expect(given!.layers.markers.filter((m) => m.focus).map((m) => m.text)).toEqual(['IN TRADE', 'intent', 'fill 2690.1'])
    const bars = asked.find((u) => u.startsWith('/api/bars/XAUUSD'))!
    expect(new URL(bars, 'http://x').searchParams.get('to')).toBeTruthy()      // bars around the time, not only to now
    await user.click(screen.getByRole('button', { name: 'Go to now' }))
    expect(spy).toHaveBeenLastCalledWith('tf=M15')
  })
})

describe('the markers as a table', () => {
  it('lists every mark with its NY time, layer and reason', async () => {
    const user = userEvent.setup()
    charts()
    await ready()
    await user.click(screen.getByRole('button', { name: 'Markers as a table' }))
    const table = screen.getByRole('table', { name: 'Markers' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows[0]).toHaveTextContent(/Tue 1 Dec 04:00.*Machine.*AT LEVEL.*THESIS → AT_LEVEL: price reached the H1 FVG/)
    expect(rows.some((r) => /Broker/.test(r.textContent ?? ''))).toBe(true)
  })
})

describe('the screen', () => {
  it('says how to get bars when there are none', async () => {
    server.use(http.get('/api/bars/:market', () => HttpResponse.json({ state: 'NO_DATA', as_of: null, source: 'terminal + data/research/snapshots',
      age_s: null, data: null, error: 'no bars for XAUUSD: start the MT5 terminal, or export a snapshot with its M1' })))
    charts()
    expect(await screen.findByText(/no bars for XAUUSD: start the MT5 terminal/)).toBeInTheDocument()
  })

  it('is accessible', async () => {
    const user = userEvent.setup()
    const { container } = charts()
    await ready()
    await user.click(screen.getByRole('button', { name: 'Markers as a table' }))
    await expectAccessible(container)
  })
})
