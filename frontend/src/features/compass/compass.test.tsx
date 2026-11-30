/**
 * The Compass (frontend-suite task 484, Requirements 7.1-7.7, 2.3, 2.5): the week's calls with the price now, the
 * rules and what a save changes before it is made, the call the runner trades on, the history against the coin and the
 * break-even, and the other sources hidden until the trader's own call is saved.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CallRow, CallsEnvelope } from '@/api/client'
import { expectAccessible } from '@/test/axe'
import { okCalls, okCallsScorecard, okMeta, okOthers } from '@/test/fixtures'
import { testQueryClient, withQuery } from '@/test/render'
import { server } from '@/test/server'

import { Compass } from './Compass'
import { OTHERS_FIRST_KEY } from './prefs'
import { changeLines, draftErrors } from './rules'

const NOW = new Date('2026-12-01T14:06:00Z')
let calls: CallsEnvelope = okCalls
let asked: URL[] = []
let saved: { market: string; body: Record<string, unknown>; header: string | null }[] = []

const row = (market: string): CallRow => okCalls.data!.rows.find((r) => r.market === market)!

beforeEach(() => {
  calls = okCalls
  asked = []
  saved = []
  server.use(
    http.get('/api/meta', () => HttpResponse.json(okMeta)),
    http.get('/api/calls', ({ request }) => { asked.push(new URL(request.url)); return HttpResponse.json(calls) }),
    http.get('/api/calls/scorecard', () => HttpResponse.json(okCallsScorecard)),
    http.get('/api/calls/others', () => HttpResponse.json(okOthers)),
    http.put('/api/calls/:market', async ({ request, params }) => {
      const body = await request.json() as Record<string, unknown>
      saved.push({ market: String(params.market), body, header: request.headers.get('X-Console') })
      const market = String(params.market)
      const before = calls.data!.rows.find((r) => r.market === market)!
      const call = { side: body.side as 'BULLISH', draw: body.draw as number, protected: body.protected as number, note: '',
                     made_at: '2026-12-01T14:06:00Z', since: '2026-12-01T14:06:00Z', late: true,
                     versions: (before.call?.versions ?? 0) + 1 }
      const runner = { state: 'PENDING' as const, side: null, draw: null, protected: null, since: null, at: '2026-12-01T14:04:00Z',
                       detail: "saved after the runner's last cycle (Tue 14:04 UTC): it takes it at the next" }
      calls = { ...calls, data: { ...calls.data!, rows: calls.data!.rows.map((r) => r.market === market ? { ...r, call, runner } : r) } }
      return HttpResponse.json({ state: 'OK', as_of: '2026-12-01T14:06:00Z', source: 'data/journal/context/calls.json', age_s: 0,
                                 error: null, data: { market, call, runner, price: before.price, price_checked: before.price !== null } })
    }),
  )
})

afterEach(() => localStorage.clear())

function compass(initial = '') {
  const spy = vi.fn()
  function Harness() {
    const [search, setSearch] = useState(initial)
    return <Compass search={search} onSearch={(next) => { spy(next); setSearch(next) }} now={NOW} />
  }
  const client = testQueryClient()
  const Wrapper = withQuery(client)
  const view = render(<Wrapper><Harness /></Wrapper>)
  return { spy, client, ...view }
}

const marketRow = (market: string) => screen.getByRole('row', { name: new RegExp(`^${market}`) })

describe('the rules, before the save', () => {
  const gold = row('XAUUSD')
  it('checks the draw and the protected level against the price, as the API does', () => {
    expect(draftErrors({ side: 'BULLISH', draw: '2680', protected: '2655' }, 2684.3))
      .toEqual(['a BULLISH draw must be above the price (2684.3)'])
    expect(draftErrors({ side: 'BULLISH', draw: '2712.4', protected: '2690' }, 2684.3))
      .toEqual(["a BULLISH call's protected level must be below the price (2684.3)"])
    expect(draftErrors({ side: 'BEARISH', draw: '1.051', protected: '1.0577' }, 1.0498))
      .toEqual(['a BEARISH draw must be below the price (1.0498)'])
    expect(draftErrors({ side: 'BULLISH', draw: '2712.4', protected: '2655' }, gold.price)).toEqual([])
  })

  it('checks the call\'s own rules, with or without a price', () => {
    expect(draftErrors({ side: null, draw: '', protected: '' }, null)).toEqual(['pick a side'])
    expect(draftErrors({ side: 'BULLISH', draw: '', protected: '2655' }, null)).toEqual(['a BULLISH call needs its draw'])
    expect(draftErrors({ side: 'BULLISH', draw: '2700', protected: 'abc' }, null))
      .toEqual(['a BULLISH call needs its protected level'])
    expect(draftErrors({ side: 'BEARISH', draw: '2700', protected: '2600' }, null))
      .toEqual(["a BEARISH call's protected level must be above its draw"])
    expect(draftErrors({ side: 'NONE', draw: '2700', protected: '' }, null)).toEqual(['NONE has no draw or protected level'])
    expect(draftErrors({ side: 'NONE', draw: '', protected: '' }, 2684.3)).toEqual([])
  })
})

describe('what a save changes', () => {
  const week = okCalls.data!
  it('says what the runner will trade, and from when', () => {
    expect(changeLines(row('XAUUSD'), 'BEARISH', week, NOW))
      .toEqual(['The runner will trade only BEARISH on XAUUSD from its next cycle.'])
    expect(changeLines(row('US500'), 'NONE', week, NOW)).toEqual(['The runner will trade nothing on US500 from its next cycle.'])
    const ahead = { ...week, open: false, opens: '2026-12-06T22:00:00Z' }
    expect(changeLines(row('XAUUSD'), 'BULLISH', ahead, NOW))
      .toEqual(['The runner will trade only BULLISH on XAUUSD from the week\'s open (Sun 6 Dec 17:00 NY).'])
  })

  it('says what happens to an open trade', () => {
    const [first, trade] = changeLines(row('GBPUSD'), 'BULLISH', week, NOW)
    expect(first).toMatch(/only BULLISH on GBPUSD/)
    expect(trade).toBe('GBPUSD has an open trade (SHORT, ticket 556). Saving replaces the call the runner replays, so '
      + 'that trade leaves its journal: it stays open at the broker with its own stop and target, the machine no longer '
      + 'manages it (no time exit), and nothing new goes to the broker on GBPUSD until it closes.')
    const paper = { ...row('GBPUSD'), open_trade: { paper: true, broker_trade_id: null, direction: null } }
    expect(changeLines(paper, 'BULLISH', week, NOW)[1])
      .toBe('GBPUSD is in a paper trade. Saving replaces the call the runner replays, so that trade leaves its journal.')
  })
})

describe('the week', () => {
  it('has a row per market with the price now, the call and the call in the runner', async () => {
    compass()
    expect(await screen.findByRole('heading', { name: 'Week of Mon 30 Nov 2026 (NY)' })).toBeInTheDocument()
    await waitFor(() => expect(marketRow('XAUUSD')).toHaveTextContent('2684.300'))
    const gold = marketRow('XAUUSD')
    expect(within(gold).getByRole('radio', { name: 'Bullish' })).toBeChecked()
    expect(within(gold).getByRole('textbox', { name: 'XAUUSD draw' })).toHaveValue('2712.4')
    expect(within(gold).getByRole('textbox', { name: 'XAUUSD protected' })).toHaveValue('2655')
    expect(gold).toHaveTextContent(/in the runner/)
    expect(marketRow('EURUSD')).toHaveTextContent(/PENDING/)
    expect(marketRow('GER40')).toHaveTextContent(/none: FLAT/)
    expect(within(marketRow('GER40')).getByTitle(/no price/)).toHaveTextContent('—')
    expect(screen.getByText(/2 of 8 called · saved calls reach the runner at its next cycle/)).toBeInTheDocument()
  })

  it('takes the week from the URL, and moves between weeks there', async () => {
    const user = userEvent.setup()
    const { spy } = compass('week=2026-11-30')
    await waitFor(() => expect(asked[0]?.searchParams.get('week')).toBe('2026-11-30'))
    await user.click(await screen.findByRole('button', { name: 'Previous week' }))
    expect(spy).toHaveBeenLastCalledWith('week=2026-11-23')
    await user.click(screen.getByRole('button', { name: 'Next week' }))
    expect(spy).toHaveBeenLastCalledWith('week=2026-11-30')
  })
})

describe('saving a call', () => {
  it('shows the rule a change breaks before the save, and keeps Save off', async () => {
    const user = userEvent.setup()
    compass()
    const draw = await screen.findByRole('textbox', { name: 'XAUUSD draw' })
    await user.clear(draw)
    await user.type(draw, '2680')
    expect(screen.getByRole('alert', { name: 'XAUUSD' })).toHaveTextContent('a BULLISH draw must be above the price (2684.3)')
    expect(screen.getByRole('button', { name: 'Save XAUUSD' })).toBeDisabled()
  })

  it('says what the save changes, saves with one press, and shows it PENDING, then in the runner', async () => {
    const user = userEvent.setup()
    const { client } = compass()
    await user.click(await within(await waitFor(() => marketRow('US500'))).findByRole('radio', { name: 'None' }))
    expect(screen.getByText('The runner will trade nothing on US500 from its next cycle.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save US500' }))
    await waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]).toEqual({ market: 'US500', header: '1',
                               body: { week: '2026-11-30', side: 'NONE', draw: null, protected: null, note: '' } })
    await waitFor(() => expect(marketRow('US500')).toHaveTextContent(/PENDING/))
    expect(screen.getByRole('status', { name: 'US500' })).toHaveTextContent('Saved. The runner takes it at its next cycle.')
    calls = { ...calls, data: { ...calls.data!, rows: calls.data!.rows.map((r) => r.market === 'US500'
      ? { ...r, runner: { ...r.runner, state: 'IN_USE', detail: 'the runner trades this call' } } : r) } }
    await act(() => client.invalidateQueries({ queryKey: ['calls'] }))        // the stream's "calls" or "status" event
    await waitFor(() => expect(marketRow('US500')).toHaveTextContent(/in the runner/))
  })

  it('shows the API\'s reason when it refuses', async () => {
    const user = userEvent.setup()
    server.use(http.put('/api/calls/:market', () => HttpResponse.json(
      { refused: 'INVALID_CALL', detail: 'the week of 2026-11-30 closed on Fri 04 Dec 22:00 UTC' }, { status: 422 })))
    compass()
    await user.click(await within(await waitFor(() => marketRow('US30'))).findByRole('radio', { name: 'None' }))
    await user.click(screen.getByRole('button', { name: 'Save US30' }))
    expect(await screen.findByRole('alert', { name: 'US30' })).toHaveTextContent(/INVALID_CALL: the week of 2026-11-30 closed/)
  })

  it('warns, before the save, what happens to an open trade', async () => {
    const user = userEvent.setup()
    compass()
    await user.click(await within(await waitFor(() => marketRow('GBPUSD'))).findByRole('radio', { name: 'None' }))
    expect(screen.getByText(/GBPUSD has an open trade \(SHORT, ticket 556\)/)).toBeInTheDocument()
  })

  it('saves nothing from a key: only the button', async () => {
    const user = userEvent.setup()
    compass()
    await user.click(await within(await waitFor(() => marketRow('US100'))).findByRole('radio', { name: 'None' }))
    await user.keyboard('{Enter}')
    expect(saved).toHaveLength(0)
  })
})

describe('the saved line', () => {
  it('says in one sentence what the save means for the runner', async () => {
    const { savedText } = await import('./CallsTable')
    const runner = row('US500').runner
    expect(savedText('US500', { ...runner, state: 'NONE' })).toBe('Saved. The runner trades nothing on US500 this week.')
    expect(savedText('US500', { ...runner, state: 'SCHEDULED' })).toBe('Saved. The runner takes it when the week opens.')
    expect(savedText('US500', { ...runner, state: 'NOT_CALL', detail: 'the runner trades ORACLE, not your calls' }))
      .toBe('Saved, but the runner trades ORACLE, not your calls.')
  })
})

describe('the history', () => {
  it('shows the hit rate with its interval against the coin and the break-even, and each past week', async () => {
    compass()
    const history = await screen.findByRole('region', { name: 'History' })
    const bar = await within(history).findByRole('img', { name: /Your weekly calls/ })
    expect(bar).toHaveAccessibleName(/54%, 95% interval 36–71%, n=28; no better than coin 50%; no better than break-even 57–60%/)
    const table = within(history).getByRole('table', { name: 'Past weeks' })
    const last = within(table).getByRole('row', { name: /23 Nov/ })
    expect(within(last).getByTitle(/XAUUSD: BULLISH, right/)).toHaveTextContent('✓')
    expect(within(last).getByTitle(/EURUSD: BEARISH, wrong/)).toHaveTextContent('✗')
    expect(within(table).getByRole('row', { name: /30 Nov/ })).toHaveTextContent(/running/)
  })

  it('says n is too small under 20 final weeks', async () => {
    server.use(http.get('/api/calls/scorecard', () => HttpResponse.json(
      { ...okCallsScorecard, data: { ...okCallsScorecard.data!, total: { n: 12, hits: 7, rate: 7 / 12, low: 0.32, high: 0.81 } } })))
    compass()
    expect(await screen.findByText('n too small (12 of 20)')).toBeInTheDocument()
  })
})

describe('the other sources', () => {
  it('stay hidden until your call is saved, then show marked unvalidated', async () => {
    compass()
    await waitFor(() => expect(marketRow('GBPUSD')).toHaveTextContent(/hidden until yours is saved/))
    const gold = marketRow('XAUUSD')
    await waitFor(() => expect(within(gold).getAllByText('UNVALIDATED').length).toBeGreaterThan(0))
    expect(gold).toHaveTextContent(/DIS.*BEARISH/)
    expect(gold).toHaveTextContent(/LLM.*BULLISH/)
  })

  it('show at once when the setting says so', async () => {
    localStorage.setItem(OTHERS_FIRST_KEY, 'true')
    compass()
    await waitFor(() => expect(marketRow('GBPUSD')).toHaveTextContent(/DIS.*BEARISH/))
    expect(marketRow('GBPUSD')).not.toHaveTextContent(/hidden until yours is saved/)
  })
})

describe('the screen', () => {
  it('is accessible', async () => {
    const { container } = compass()
    await waitFor(() => expect(marketRow('XAUUSD')).toHaveTextContent('2684.300'))
    await screen.findByRole('img', { name: /Your weekly calls/ })
    await expectAccessible(container)
  })
})
