/**
 * The Scorecard (frontend-suite task 489, Requirements 12.1-12.5, 2.3, 2.4, 2.6): each part against its null, the demo
 * account's equity and the road to real money.
 *
 * Lightweight Charts can't draw in jsdom, so the equity chart is swapped for a stand-in showing what it was given;
 * the e2e test draws the real one.
 */
import { render, screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { NoculusEnvelope, ScorecardEnvelope, ScoreRow } from '@/api/client'
import { wallSeconds } from '@/charts/wall'
import { expectAccessible } from '@/test/axe'
import { okNoculus, okScorecard } from '@/test/fixtures'
import { withQuery } from '@/test/render'
import { server } from '@/test/server'

import { Scorecard } from './Scorecard'
import { FORBIDDEN } from './wording'

type Given = { points: { time: number; equity: number; balance: number }[]; closes: { time: number; equity: number }[] }
let given: Given | null = null
vi.mock('./LazyEquityChart', () => ({
  LazyEquityChart: (props: Given) => {
    given = props
    return <div data-testid="equity-chart" />
  },
}))

let answer: ScorecardEnvelope = okScorecard
let noculus: NoculusEnvelope = okNoculus

beforeEach(() => {
  given = null
  answer = okScorecard
  noculus = okNoculus
  server.use(http.get('/api/scorecard', () => HttpResponse.json(answer)),
             http.get('/api/noculus/summary', () => HttpResponse.json(noculus)))
})

function scorecard() {
  const Wrapper = withQuery()
  return render(<Wrapper><Scorecard /></Wrapper>)
}

const part = (name: string) => screen.findByRole('listitem', { name: new RegExp(`^${name}`) })
const withRows = (change: (rows: ScoreRow[]) => ScoreRow[]): ScorecardEnvelope =>
  ({ ...okScorecard, data: { ...okScorecard.data!, rows: change(okScorecard.data!.rows) } })

describe('each part against its null', () => {
  it("is one row per part in the API's order, the unvalidated ones marked, nothing ranked", async () => {
    scorecard()
    const list = await screen.findByRole('list', { name: 'Each part against its null' })
    const items = within(list).getAllByRole('listitem')
    expect(items.map((i) => i.getAttribute('data-part'))).toEqual(['calls', 'blind', 'dis', 'llm', 'demo'])
    expect(within(items[2]).getByText('UNVALIDATED')).toBeInTheDocument()
    expect(within(items[3]).getByText('UNVALIDATED')).toBeInTheDocument()
    expect(within(items[0]).queryByText('UNVALIDATED')).toBeNull()
    expect(screen.queryByText(/\brank|best part|weight/i)).toBeNull()
  })

  it('draws each estimate against its nulls, in each relation: above, below, or no better than', async () => {
    scorecard()
    const calls = await part('Your weekly calls')
    expect(within(calls).getByText('54% (35–72%, n=28)')).toBeInTheDocument()
    expect(within(calls).getByText('no better than coin 50%')).toBeInTheDocument()
    expect(within(calls).getByText('no better than break-even 57–60%')).toBeInTheDocument()
    const blind = await part('Your blind weekly calls')
    expect(within(blind).getByText('above coin 50%')).toBeInTheDocument()
    expect(within(blind).getByText('no better than drift 55%')).toBeInTheDocument()
    expect(within(await part('AlgoMindDIS side')).getByText('below coin 50%')).toBeInTheDocument()
    expect(within(await part('AlgoMindDIS side')).getByText('3 market-weeks without bars to score it on')).toBeInTheDocument()
  })

  it('shows no number below the minimum: "n too small" with the count', async () => {
    scorecard()
    const llm = await part('Language-model side')
    expect(within(llm).getByText('n too small (16 of 20)')).toBeInTheDocument()
    expect(within(llm).queryByText(/n=16\)/)).toBeNull()
    expect(within(llm).getByText('against coin 50%')).toBeInTheDocument()
  })

  it('says what writes a part with nothing yet', async () => {
    scorecard()
    const demo = await part('V1 on the demo')
    expect(within(demo).getByText(/no broker trades yet: .*te_mt5_ledger\.json/)).toBeInTheDocument()
    expect(within(demo).getByText('against flat 0.00R')).toBeInTheDocument()
  })

  it('measures R per trade against flat and its paper copy, on a scale around zero', async () => {
    answer = withRows((rows) => rows.map((r) => (r.part !== 'demo' ? r : {
      ...r, state: 'OK', n: 31, value: 0.5, low: -0.1, high: 1.1, note: null,
      nulls: [{ label: '0R', value: 0, low: null, high: null, n: null },
              { label: 'the paper copy', value: 0.4, low: 0.05, high: 0.8, n: 31 }] })))
    scorecard()
    const demo = await part('V1 on the demo')
    expect(within(demo).getByText('+0.50R (−0.10–+1.10R, n=31)')).toBeInTheDocument()
    expect(within(demo).getByText('no better than flat 0.00R')).toBeInTheDocument()
    expect(within(demo).getByText('no better than the paper copy +0.40R')).toBeInTheDocument()
  })

  it('keeps the learning loop off while no part beats every null', async () => {
    scorecard()
    expect(await screen.findByTestId('learning')).toHaveTextContent('The learning loop is off: no part beats its null yet.')
  })

  it('names a part that clears every null, and the loop still waits for you', async () => {
    answer = withRows((rows) => rows.map((r) => (r.part !== 'blind' ? r : { ...r, low: 0.6, high: 0.8, value: 0.7 })))
    scorecard()
    expect(await screen.findByTestId('learning')).toHaveTextContent(
      'Above every null: Your blind weekly calls. The learning loop stays off until you turn it on.')
  })
})

describe('the wording', () => {
  it('reads a result at its null as "no better than" the null, with both numbers', async () => {
    scorecard()
    const calls = await part('Your weekly calls')
    expect(calls).toHaveTextContent(/54% \(35–72%, n=28\).*no better than coin 50%/)
  })

  it('uses edge, works or confirmed only under a passed test that the label names', async () => {
    const road = okScorecard.data!.road
    answer = { ...okScorecard, data: { ...okScorecard.data!, road: { ...road, stages: road.stages.map((s) => (s.id !== 'replay' ? s
      : { ...s, evidence: 'V1 confirmed on 3 windows, with the side given' })) } } }
    const { container } = scorecard()
    await screen.findByText(/V1 confirmed on 3 windows/)
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
    const found: string[] = []
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!FORBIDDEN.test(node.textContent ?? '')) continue
      const under = node.parentElement?.closest('[data-passed-test]')
      found.push(under ? `under ${under.getAttribute('data-passed-test')}` : `loose: ${node.textContent}`)
    }
    expect(found).toEqual(['under H-AG PASSES'])
  })
})

describe('the demo account', () => {
  it("draws the equity from the account's snapshots, each day's close marked, and says it in words", async () => {
    scorecard()
    const account = await screen.findByRole('region', { name: 'Demo account' })
    await within(account).findByTestId('equity-chart')
    expect(given!.points.map((p) => [p.time, p.equity])).toEqual([
      [wallSeconds('2026-11-30T15:00:00Z'), 10_000], [wallSeconds('2026-11-30T21:30:00Z'), 10_050],
      [wallSeconds('2026-11-30T23:00:00Z'), 10_040], [wallSeconds('2026-12-01T14:00:00Z'), 10_100]])
    expect(given!.closes).toEqual([{ time: wallSeconds('2026-11-30T21:30:00Z'), equity: 10_050 }])
    expect(within(account).getByText(
      'Equity $10,100.00 at Tue 1 Dec 09:00 NY, from $10,000.00 at Mon 30 Nov 10:00 NY; 1 closed day.')).toBeInTheDocument()
    const closes = within(account).getByRole('table', { name: "Each day's close" })
    // The snapshot standing for the close says its time: a runner stopped at noon doesn't pass for 17:00.
    expect(within(closes).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual(['Mon 30 Nov 202616:30$10,050.00$10,050.00'])
  })

  it('without snapshots says what writes them', async () => {
    answer = { ...okScorecard, data: { ...okScorecard.data!, equity: { state: 'NO_DATA', source: 'data/live/te_mt5_equity.jsonl',
      points: [], day_closes: [], note: 'no snapshots yet: python -m thesis_engine live --broker mt5 writes '
        + 'data/live/te_mt5_equity.jsonl at each sync with the terminal' } } }
    scorecard()
    const account = await screen.findByRole('region', { name: 'Demo account' })
    expect(await within(account).findByText(/no snapshots yet: .*te_mt5_equity\.jsonl/)).toBeInTheDocument()
    expect(within(account).queryByTestId('equity-chart')).toBeNull()
  })
})

describe('the road to real money', () => {
  it('shows each stage, the passed one under its test, and no target where no bar is registered', async () => {
    scorecard()
    const road = await screen.findByRole('list', { name: 'Road to real money' })
    const [replay, demo, small, live] = within(road).getAllByRole('listitem')
    expect(replay).toHaveTextContent(/^1Replay.*passed/)
    expect(replay).toHaveAttribute('data-passed-test', 'H-AG PASSES')
    expect(replay).toHaveTextContent("H-AG, V1 with the week's real side (hindsight)")
    expect(replay).toHaveTextContent('registered in docs/research/SEARCH_2018_2024.md')
    expect(demo).toHaveTextContent(/^2Demo.*no pre-registered bar yet/)
    expect(demo).toHaveTextContent('V1 on the demo: n too small (0 of 30)')
    expect(demo).not.toHaveAttribute('data-passed-test')
    expect(small).toHaveTextContent(/^3Small live.*waits for Demo/)
    expect(live).toHaveTextContent(/^4Live.*waits for Small live/)
    for (const stage of [demo, small, live]) expect(within(stage).queryByText(/^Bar:/)).toBeNull()
  })
})

describe('the road without its file', () => {
  it('says the file is not written yet, so no stage has a bar', async () => {
    const road = okScorecard.data!.road
    answer = { ...okScorecard, data: { ...okScorecard.data!, road: { ...road, state: 'NO_DATA', stages: road.stages.map((s) => ({
      ...s, status: s.id === 'replay' ? 'no bar' : 'waits', verdict: null, bar: null, registered: null, result: null,
      evidence: null, note: 'no pre-registered bar yet' })) } } }
    scorecard()
    expect(await screen.findByText('from config/research/road.toml: not written yet, so no stage has a bar'))
      .toBeInTheDocument()
  })
})

describe('blind practice in Noculus', () => {
  const blind = () => screen.findByRole('region', { name: 'Blind practice in Noculus' })

  it('says the reads and the weekly calls made, each too few for a number yet, and opens Noculus in its own tab', async () => {
    scorecard()
    const panel = await blind()
    expect(await within(panel).findByText('3 weekly calls of 300; 2 with a side, 1 recognised chart left out.')).toBeInTheDocument()
    expect(within(panel).getAllByText('n too small (2 of 20)')).toHaveLength(2)            // the week and the race
    expect(within(panel).getByText('10 days started, none revealed yet.')).toBeInTheDocument()
    expect(within(panel).getByText('n too small (0 of 20)')).toBeInTheDocument()
    const open = within(panel).getByRole('link', { name: 'Open Noculus (new tab)' })
    expect(open).toHaveAttribute('href', 'http://127.0.0.1:8765')
    expect(open).toHaveAttribute('target', '_blank')
    expect(within(panel).getByRole('link', { name: 'Open the weekly calls (new tab)' })).toHaveAttribute('href', 'http://127.0.0.1:8765/weekly')
  })

  it('reads each measure against its null once there are enough: the drift, the control, a driftless path', async () => {
    const d = okNoculus.data!
    noculus = { ...okNoculus, data: { ...d,
      weekly: { ...d.weekly, calls: 41, sided: 40, recognised: 1, week: { n: 40, hit: 0.58, base: 0.52, excess: 0.06, lo: -0.05, hi: 0.17 },
                race: { n: 38, hit: 0.45, base: 0.42, excess: 0.03, lo: -0.08, hi: 0.14 } },
      reads: { ...d.reads, reading: 1, revealed: 25, thesis_days: 22, no_thesis_days: 3, draw_rate: 0.5, draw_low: 0.3,
               draw_high: 0.7, mean_p_coin: 0.41, trades: 12, mean_r: 0.35, total_r: 4.2 } } }
    scorecard()
    const panel = await blind()
    expect(await within(panel).findByText('58% (47–69%, n=40)')).toBeInTheDocument()
    expect(within(panel).getByText('no better than the drift 52%')).toBeInTheDocument()
    expect(within(panel).getByText('45% (34–56%, n=38)')).toBeInTheDocument()
    expect(within(panel).getByText('no better than the control 42%')).toBeInTheDocument()
    expect(within(panel).getByText('50% (30–70%, n=22)')).toBeInTheDocument()
    expect(within(panel).getByText('no better than a driftless path 41%')).toBeInTheDocument()
    expect(within(panel).getByText('10 days started, 25 revealed (22 with a thesis); 12 trades, +0.35R a trade.')).toBeInTheDocument()
  })

  it('says where to make them when there are none', async () => {
    noculus = { state: 'NO_DATA', source: 'data/journal', error: 'no blind reads or weekly calls yet: make them in Noculus '
      + '(http://127.0.0.1:8765): the replay at /, the weekly calls at /weekly' }
    scorecard()
    expect(await within(await blind()).findByText(/no blind reads or weekly calls yet/)).toBeInTheDocument()
  })
})

describe('accessibility', () => {
  it('passes axe', async () => {
    const { container } = scorecard()
    await screen.findByRole('list', { name: 'Road to real money' })
    await expectAccessible(container)
  })
})
