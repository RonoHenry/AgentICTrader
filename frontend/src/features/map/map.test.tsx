/**
 * The Map (frontend-suite task 487, Requirements 8.1-8.4, 2.5): AlgoMindDIS's map of a market, always marked
 * UNVALIDATED with the failed tests named. The strip of D1 closes picks the close; the card shows everything read at it;
 * "Open on chart" draws its lines on Charts.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { DisEnvelope } from '@/api/client'
import { expectAccessible } from '@/test/axe'
import { okDis, okMeta } from '@/test/fixtures'
import { withQuery } from '@/test/render'
import { server } from '@/test/server'

import { MarketMap } from './Map'

let asked: string[] = []
let answer: DisEnvelope = okDis

beforeEach(() => {
  asked = []
  answer = okDis
  server.use(
    http.get('/api/meta', () => HttpResponse.json(okMeta)),
    http.get('/api/dis/:market', ({ request }) => {
      asked.push(decodeURIComponent(request.url.replace(/^https?:\/\/[^/]+/, '')))
      return HttpResponse.json(answer)
    }),
  )
})

function map(initial = '') {
  const spy = vi.fn()
  const onMarket = vi.fn()
  function Harness() {
    const [search, setSearch] = useState(initial)
    return <MarketMap market="XAUUSD" search={search} onSearch={(next) => { spy(next); setSearch(next) }} onMarket={onMarket} />
  }
  const Wrapper = withQuery()
  const view = render(<Wrapper><Harness /></Wrapper>)
  return { spy, onMarket, ...view }
}

const band = () => screen.getByRole('note', { name: 'Unvalidated' })
const strip = () => screen.getByRole('group', { name: 'D1 closes' })
const card = () => screen.findByRole('region', { name: /^At the close of/ })

describe('the band', () => {
  it('says UNVALIDATED and names the failed tests, with what they found', async () => {
    map()
    expect(band()).toHaveTextContent(/UNVALIDATED/)
    expect(band()).toHaveTextContent(/H-AE/)
    expect(band()).toHaveTextContent(/H-AF/)
    await waitFor(() => expect(band()).toHaveTextContent(/12\.4% of the time/))          // the API's own words
  })

  it('stays when there is no map, beside the reason', async () => {
    answer = { state: 'NO_DATA', source: 'data/research/snapshots/x.parquet', error: 'only 100 trading days of XAUUSD' }
    map()
    expect(await screen.findAllByText(/only 100 trading days of XAUUSD/)).not.toHaveLength(0)
    expect(band()).toHaveTextContent(/UNVALIDATED.*H-AE.*H-AF/)
  })
})

describe('the strip', () => {
  it('has one button per D1 close, the close shown pressed, coloured by state and named in words', async () => {
    map()
    await waitFor(() => expect(within(strip()).getAllByRole('button')).toHaveLength(5))
    const closes = within(strip()).getAllByRole('button')
    expect(closes.at(-1)).toHaveAttribute('aria-pressed', 'true')
    expect(closes.at(-1)).toHaveAccessibleName('Mon 30 Nov 2026: TRANSITIONAL (bullish side), bullish 0.41, bearish 0.47')
    expect(closes[0]).toHaveAccessibleName('Tue 24 Nov 2026: UNDETERMINED, bullish 0.31, bearish 0.22')
    expect(closes[1]).toHaveAttribute('data-state', 'BULLISH')
    expect(asked[0]).toBe('/api/dis/XAUUSD?closes=60')
  })

  it('asks for the close clicked, and moves with the arrow keys', async () => {
    const user = userEvent.setup()
    const { spy } = map()
    await waitFor(() => expect(within(strip()).getAllByRole('button')).toHaveLength(5))
    await user.click(within(strip()).getByRole('button', { name: /^Wed 25 Nov/ }))
    expect(spy).toHaveBeenLastCalledWith('at=2026-11-25T22%3A00%3A00Z')
    // The card reads that close; the strip keeps its window to the last close.
    await waitFor(() => expect(asked).toContain('/api/dis/XAUUSD?at=2026-11-25T22:00:00Z&closes=1'))
    expect(within(strip()).getByRole('button', { name: /^Wed 25 Nov/ })).toHaveAttribute('aria-pressed', 'true')
    expect(within(strip()).getAllByRole('button')).toHaveLength(5)
    await user.keyboard('{ArrowLeft}')
    expect(spy).toHaveBeenLastCalledWith('at=2026-11-24T22%3A00%3A00Z')
    expect(within(strip()).getByRole('button', { name: /^Tue 24 Nov/ })).toHaveFocus()
  })

  it('lists the changes with their triggers', async () => {
    map()
    const changes = await screen.findByRole('table', { name: 'Changes' })
    const rows = within(changes).getAllByRole('row').slice(1)
    expect(rows.map((r) => r.textContent)).toEqual([
      'Wed 25 Nov 2026UNDETERMINED → BULLISHestablished: 0.53 vs 0.26',
      'Mon 30 Nov 2026BULLISH → TRANSITIONALthe D1 structure broke bearish',
    ])
  })

  it('reads a window of closes from the URL, and changes it', async () => {
    const user = userEvent.setup()
    const { spy } = map('closes=120')
    await waitFor(() => expect(asked[0]).toBe('/api/dis/XAUUSD?closes=120'))
    const window = screen.getByRole('group', { name: 'Window' })
    expect(within(window).getByRole('button', { name: '120 closes' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(within(window).getByRole('button', { name: '20 closes' }))
    expect(spy).toHaveBeenLastCalledWith('closes=20')
  })
})

describe('the card', () => {
  it('shows the side with its draw, protected level and since when', async () => {
    map()
    const at = await card()
    expect(at).toHaveAccessibleName('At the close of Mon 30 Nov 2026')
    const side = within(at).getByTestId('dis-side')
    expect(side).toHaveTextContent('TRANSITIONAL')
    expect(side.querySelector('[data-unvalidated="true"]')).toHaveTextContent('BULLISH')
    expect(side.textContent?.match(/BULLISH/g)).toHaveLength(1)                     // the state only when it isn't the side
    expect(within(at).getByTestId('dis-draw')).toHaveTextContent('2712.400')
    expect(within(at).getByTestId('dis-draw')).toHaveTextContent('the W1 high 2712.4')
    expect(within(at).getByTestId('dis-protected')).toHaveTextContent('2655.000')
    expect(within(at).getByTestId('dis-since')).toHaveTextContent('since Wed 25 Nov 2026, 4 closes')
  })

  it('says the side once when the state is the side', async () => {
    answer = { ...okDis, data: { ...okDis.data!, detail: { ...okDis.data!.detail!, state: 'BULLISH' } } }
    map()
    const side = within(await card()).getByTestId('dis-side')
    expect(side.textContent?.match(/BULLISH/g)).toHaveLength(1)
    expect(side.querySelector('[data-unvalidated="true"]')).toHaveTextContent('BULLISH')
  })

  it('shows the scores by category with their weights and the bar to establish', async () => {
    map()
    const scores = within(await card()).getByRole('table', { name: 'Scores' })
    const rows = within(scores).getAllByRole('row').slice(1).map((r) => [...r.querySelectorAll('th,td')].map((c) => c.textContent))
    expect(rows).toEqual([
      ['Structure', '25%', '0.00', '1.00'], ['Liquidity', '25%', '0.50', '0.00'], ['Premium / discount', '20%', '1.00', '0.00'],
      ['PD arrays', '15%', '0.75', '0.00'], ['Delivery', '15%', '0.38', '0.25'], ['Weighted', '', '0.41', '0.47'],
      ['Higher frames', '', '0.60', '0.20'],
    ])
    expect(within(await card()).getByText(/establishes at 0\.50 with a lead of 0\.20; challenged when the other side leads by 0\.30/))
      .toBeInTheDocument()
  })

  it('shows the evidence both ways, both branches, the frames and the arrays', async () => {
    map()
    const at = await card()
    expect(within(within(at).getByRole('list', { name: 'Evidence for bullish' })).getAllByRole('listitem')).toHaveLength(2)
    expect(within(at).getByRole('list', { name: 'Evidence for bearish' })).toHaveTextContent('the D1 structure broke bearish')
    expect(within(at).getByRole('list', { name: 'Bullish branch' })).toHaveTextContent('the W1 high 2712.4')
    expect(within(at).getByRole('list', { name: 'Bearish branch' })).toHaveTextContent('the D1 low 2655.0')
    const frames = within(within(at).getByRole('table', { name: 'Frames' })).getAllByRole('row').slice(1)
    expect(frames.map((r) => r.querySelector('th')?.textContent)).toEqual(['MN1', 'W1', 'D1'])
    expect(frames[0]).toHaveTextContent('2400.000 – 2800.000')
    expect(frames[1]).toHaveTextContent('broken')
    expect(within(within(at).getByRole('table', { name: 'Arrays in play' })).getAllByRole('row')).toHaveLength(3)
  })

  it('tells the narrative in the voice face', async () => {
    map()
    const story = within(await card()).getByTestId('dis-narrative')
    expect(story).toHaveTextContent(/TRANSITIONAL \(BULLISH\), confidence 0\.41\./)
    expect(story.className).toMatch(/font-voice/)
  })

  it('opens the market on Charts at that close, with the map drawn', async () => {
    map()
    await card()
    expect(screen.getByRole('link', { name: 'Open on chart' }))
      .toHaveAttribute('href', '/charts/XAUUSD?tf=D1&at=2026-11-30T22%3A00%3A00Z&map=on')
  })

  it('opens another market', async () => {
    const user = userEvent.setup()
    const { onMarket } = map()
    await screen.findByRole('option', { name: 'EURUSD' })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Market' }), 'EURUSD')
    expect(onMarket).toHaveBeenCalledWith('EURUSD')
  })
})

describe('accessibility', () => {
  it('passes axe', async () => {
    const { container } = map()
    await card()
    await expectAccessible(container)
  })
})
