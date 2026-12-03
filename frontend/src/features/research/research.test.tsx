/**
 * Research (frontend-suite task 491, Requirements 13.1-13.4, 6.8): the backtest runs, a run's page, two runs compared,
 * and the hypotheses. Lightweight Charts can't draw in jsdom, so the line chart is swapped for a stand-in showing what
 * it was given.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { RunCompareEnvelope } from '@/api/client'
import type { LineSeries } from '@/charts/LineChart'
import { wallSeconds } from '@/charts/wall'
import { expectAccessible } from '@/test/axe'
import { okCompare, okHypotheses, okRun, okRuns, okRunTrades, RUNS } from '@/test/fixtures'
import { withQuery } from '@/test/render'
import { server } from '@/test/server'

import { Compare } from './Compare'
import { HypothesesList } from './HypothesesList'
import { histogram } from './histogram'
import { Run } from './Run'
import { Runs } from './Runs'

let drawn: LineSeries[] | null = null
vi.mock('@/charts/LazyLineChart', () => ({
  LazyLineChart: (props: { series: LineSeries[]; label: string }) => {
    drawn = props.series
    return <div data-testid="line-chart" role="figure" aria-label={props.label} />
  },
}))

let compareAnswer: RunCompareEnvelope = okCompare

beforeEach(() => {
  drawn = null
  compareAnswer = okCompare
  server.use(
    http.get('/api/research/runs', () => HttpResponse.json(okRuns)),
    http.get('/api/research/runs/:id', () => HttpResponse.json(okRun)),
    http.get('/api/research/runs/:id/trades', () => HttpResponse.json(okRunTrades)),
    http.get('/api/research/compare', () => HttpResponse.json(compareAnswer)),
    http.get('/api/research/hypotheses', () => HttpResponse.json(okHypotheses)),
  )
})

function show(ui: React.ReactElement) {
  const Wrapper = withQuery()
  return render(<Wrapper>{ui}</Wrapper>)
}

/** A table's rows once it has any (a run's trades arrive after its page). */
async function rowsOf(name: string) {
  const table = await screen.findByRole('table', { name })
  await waitFor(() => expect(within(table).getAllByRole('row').length).toBeGreaterThan(1))
  return within(table).getAllByRole('row').slice(1)
}

describe('the runs', () => {
  it("lists them newest first, each run's net R per trade against flat with its interval, its commit and report", async () => {
    show(<Runs />)
    const [variant, base] = await rowsOf('Backtest runs')
    expect(within(variant).getByRole('link', { name: 'min_rr_5' })).toHaveAttribute('href', `/research/runs/${RUNS.b}`)
    expect(variant).toHaveTextContent('−0.12R (−0.49–+0.28R, n=99)')
    expect(variant).toHaveTextContent('no better than flat 0.00R')
    expect(variant).toHaveTextContent('a1c84982')
    expect(within(variant).getByText('DIRTY')).toBeInTheDocument()
    expect(within(base).getByRole('link', { name: 'base' })).toHaveAttribute('href', `/research/runs/${RUNS.a}`)
    expect(base).toHaveTextContent('+0.25R (−0.19–+0.73R, n=116)')
    expect(base).toHaveTextContent('XAUUSD, EURUSD')
    expect(base).toHaveTextContent('1 Jan 2025 to 1 Jul 2025')
    expect(within(base).queryByText('DIRTY')).toBeNull()
  })

  it('compares two once two are picked, in the order picked', async () => {
    const user = userEvent.setup()
    show(<Runs />)
    await screen.findByRole('table', { name: 'Backtest runs' })
    expect(screen.queryByRole('link', { name: 'Compare the two runs' })).toBeNull()
    await user.click(screen.getByRole('checkbox', { name: /^Compare base/ }))
    await user.click(screen.getByRole('checkbox', { name: /^Compare min_rr_5/ }))
    expect(screen.getByRole('link', { name: 'Compare the two runs' }))
      .toHaveAttribute('href', `/research/compare?a=${RUNS.a}&b=${RUNS.b}`)
    expect(screen.getByRole('checkbox', { name: /^Compare base/ })).toBeChecked()
  })

  it('links the hypotheses beside the runs', async () => {
    show(<Runs />)
    const nav = await screen.findByRole('navigation', { name: 'Research' })
    expect(within(nav).getByRole('link', { name: 'Runs' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Hypotheses' })).toHaveAttribute('href', '/research/hypotheses')
  })
})

describe('a run', () => {
  it('shows what it ran, its net R per trade against flat, its stats and its report', async () => {
    show(<Run id={RUNS.a} />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Run · base' })).toBeInTheDocument()
    const overall = await screen.findByRole('region', { name: 'Net R per trade' })
    expect(overall).toHaveTextContent('+0.25R (−0.19–+0.73R, n=116)')
    expect(overall).toHaveTextContent('no better than flat 0.00R')
    expect(overall).toHaveTextContent('116 trades · win rate 19% · profit factor 1.30 · max drawdown 14.20R · costs 0.15R a trade')
    expect(screen.getByRole('link', { name: 'Open the report' })).toHaveAttribute('href', okRun.data!.report!)
    expect(screen.getByText(/exness-standard/)).toBeInTheDocument()
  })

  it('draws its equity in R from the closed trades, and the R distribution', async () => {
    show(<Run id={RUNS.a} />)
    await screen.findByTestId('line-chart')
    const equity = drawn!.find((s) => s.id === 'equity')!
    expect(equity.points.map((p) => p.time)).toEqual(okRun.data!.r_series.map((p) => wallSeconds(p.at)))
    expect(equity.points.map((p) => Number(p.value.toFixed(2)))).toEqual([-1.03, 3.39, 2.48, 2.68])
    expect(screen.getByText('+2.68R over 4 closed trades; the deepest drawdown 1.03R.')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /^R per trade: 4 trades, 2 at or below 0R, 2 above; from −1\.03R to \+4\.42R\.$/ }))
      .toBeInTheDocument()
  })

  it('breaks it down, each bucket against flat, too few without a number', async () => {
    show(<Run id={RUNS.a} />)
    const [eur, gold] = await rowsOf('By instrument')
    expect(eur).toHaveTextContent('+0.40R (+0.05–+0.80R, n=60)')
    expect(eur).toHaveTextContent('above flat 0.00R')
    expect(gold).toHaveTextContent('n too small (9 of 30)')
    expect(await rowsOf('By direction')).toHaveLength(2)
  })

  it('lists its trades, each opening on the chart at its fill with its marks', async () => {
    show(<Run id={RUNS.a} />)
    const [first, second] = await rowsOf('Trades')
    expect(first).toHaveTextContent('XAUUSD')
    expect(first).toHaveTextContent('+2.96R')
    expect(first).toHaveTextContent('$296.00')
    expect(second).toHaveTextContent('−1.04R')
    expect(within(first).getByRole('link', { name: 'Open sim-000002 on the chart' })).toHaveAttribute('href',
      `/charts/XAUUSD?tf=M15&at=2026-12-01T13%3A35%3A00Z&run=${RUNS.a}&trade=sim-000002`)
  })
})

describe('the R distribution', () => {
  it('counts the trades in half-R bins from the lowest to the highest', () => {
    const bins = histogram([-1.03, 4.42, -0.91, 0.2], 0.5)
    expect(bins).toHaveLength(12)
    expect(bins[0].from).toBe(-1.5)
    expect(bins.filter((b) => b.n > 0).map((b) => [b.from, b.n])).toEqual([[-1.5, 1], [-1, 1], [0, 1], [4, 1]])
    expect(histogram([], 0.5)).toEqual([])
  })
})

describe('two runs compared', () => {
  it('puts them side by side on the same measures, with the difference and its interval', async () => {
    show(<Compare a={RUNS.a} b={RUNS.b} />)
    const table = await screen.findByRole('table', { name: 'Two runs' })
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Measure', 'base', 'min_rr_5'])
    const trades = within(table).getByRole('row', { name: /^Trades/ })
    expect(trades).toHaveTextContent('11699')
    const difference = screen.getByRole('region', { name: 'The difference' })
    expect(difference).toHaveTextContent('−0.37R (−0.95–+0.21R, n=99)')
    expect(difference).toHaveTextContent('no better than no difference 0.00R')
    expect(screen.getByText('What differs: the variant, the commit, whether it was dirty.')).toBeInTheDocument()
  })

  it('says when the two ran on different data', async () => {
    compareAnswer = { ...okCompare, data: { ...okCompare.data!, same_data: false, differs: ['variant', 'data'],
                                             note: 'not the same data: the difference mixes the data with the code' } }
    show(<Compare a={RUNS.a} b={RUNS.b} />)
    expect(await screen.findByText('not the same data: the difference mixes the data with the code')).toBeInTheDocument()
    expect(screen.getByText('What differs: the variant, the data.')).toBeInTheDocument()
  })
})

describe('the hypotheses', () => {
  it('lists them by family, each with its registration, its statement on open and its results', async () => {
    const user = userEvent.setup()
    show(<HypothesesList />)
    const bias = await screen.findByRole('region', { name: 'bias' })
    const items = within(bias).getAllByRole('listitem')
    expect(items.map((i) => i.getAttribute('data-id'))).toEqual(['H001', 'H003'])
    expect(within(items[0]).getByText('pre-registered')).toBeInTheDocument()
    expect(within(items[1]).getByText('changed since registered')).toBeInTheDocument()
    expect(items[0]).toHaveTextContent('FAIL · rate 0.54 (0.46–0.62), n=140')
    const po3 = screen.getByRole('region', { name: 'po3' })
    expect(within(po3).getByText('draft')).toBeInTheDocument()
    expect(po3).toHaveTextContent('not pre-registered: committing the file registers it')
    const statement = within(items[0]).getByText('Statement')
    await user.click(statement)
    expect(statement.closest('details')).toHaveAttribute('open')
    expect(within(items[0]).getByText('Bias is judged by what the D1 candle delivers, not by its close.')).toBeVisible()
  })
})

describe('accessibility', () => {
  it('passes axe on each page', async () => {
    for (const ui of [<Runs key="runs" />, <Run key="run" id={RUNS.a} />, <Compare key="cmp" a={RUNS.a} b={RUNS.b} />,
                      <HypothesesList key="h" />]) {
      const { container, unmount } = show(ui)
      await screen.findAllByRole('table').catch(() => screen.findAllByRole('listitem'))
      await expectAccessible(container)
      unmount()
    }
  })
})
