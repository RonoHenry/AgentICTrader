/**
 * The Journal (frontend-suite task 480, Requirements 11 and 15.2): every decision in one timeline, its filters in the
 * URL, the chain of the entry picked, the chart at its time, the CSV of the filter and the memory panel's off state.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { JournalEntry, JournalEnvelope } from '@/api/client'
import { expectAccessible } from '@/test/axe'
import { JOURNAL, okChain, okJournal, okMeta } from '@/test/fixtures'
import { withQuery } from '@/test/render'
import { server } from '@/test/server'

import { apiQuery, chartHref, csvHref, parseFilters, toSearch } from './filters'
import { Journal } from './Journal'

let asked: URL[] = []
let chains: URL[] = []

function serve(page: JournalEnvelope | ((url: URL) => JournalEnvelope) = okJournal) {
  server.use(
    http.get('/api/journal', ({ request }) => {
      const url = new URL(request.url)
      asked.push(url)
      return HttpResponse.json(typeof page === 'function' ? page(url) : page)
    }),
  )
}

beforeEach(() => {
  asked = []
  chains = []
  serve()
  server.use(
    http.get('/api/meta', () => HttpResponse.json(okMeta)),
    http.get('/api/journal/chain', ({ request }) => {
      chains.push(new URL(request.url))
      return HttpResponse.json(okChain)
    }),
  )
})

/** The screen with its URL held the way the router holds it: each change of the filters becomes the new search. */
function journal(initial = '') {
  const spy = vi.fn()
  function Harness() {
    const [search, setSearch] = useState(initial)
    return <Journal search={search} onSearch={(next) => { spy(next); setSearch(next) }} />
  }
  const Wrapper = withQuery()
  const view = render(<Wrapper><Harness /></Wrapper>)
  return { spy, ...view }
}

const list = () => screen.getByRole('list', { name: 'Journal entries' })
const row = (text: RegExp | string) => within(list()).getByRole('button', { name: text instanceof RegExp ? text : new RegExp(text) })

describe('the filters in the URL', () => {
  it('read the market, kinds, day, text, order and entry, and drop a kind they don\'t know', () => {
    const f = parseFilters('market=xauusd&kind=bridge,control,gossip&day=2026-12-01&q=asia&order=o2&entry=e1')
    expect(f).toEqual({ market: 'XAUUSD', kinds: ['bridge', 'control'], day: '2026-12-01', q: 'asia', order: 'o2', entry: 'e1' })
    expect(parseFilters('day=1 Dec').day).toBeNull()
  })

  it('write back the same, in one order, and leave out what is empty', () => {
    const f = parseFilters('q=asia&kind=control,bridge&market=XAUUSD')
    expect(toSearch(f)).toBe('market=XAUUSD&kind=bridge,control&q=asia')
    expect(toSearch(parseFilters(''))).toBe('')
  })

  it('ask the API without the entry picked, and export the same filter', () => {
    const f = parseFilters('market=XAUUSD&kind=bridge&entry=e1')
    expect(apiQuery(f)).toEqual({ market: 'XAUUSD', kind: 'bridge' })
    expect(csvHref(f)).toBe('/api/journal.csv?market=XAUUSD&kind=bridge')
  })

  it('open the chart at an entry\'s time, with its order', () => {
    expect(chartHref(JOURNAL[1])).toBe('/charts/XAUUSD?at=2026-12-01T14%3A00%3A00Z&order=o1')
    expect(chartHref(JOURNAL[7])).toBe('/charts/XAUUSD?at=2026-12-01T13%3A25%3A00Z')
    expect(chartHref(JOURNAL[0])).toBeNull()                                  // a control action has no market
  })
})

describe('the timeline', () => {
  it('lists every entry newest first, with its NY time, kind, market and why', async () => {
    journal()
    await waitFor(() => expect(within(list()).getAllByRole('listitem')).toHaveLength(JOURNAL.length))
    const items = within(list()).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent(/Tue 09:02:14.*Control.*KILL done by the runner: now HALTED.*closed 1, cancelled 0/)
    expect(items[7]).toHaveTextContent(/Tue 08:25:00.*Machine.*XAUUSD.*AT_LEVEL → ARMED.*M5 swept the Asia low/)
    expect(screen.getByText('9 entries')).toBeInTheDocument()
  })

  it('asks the API with the URL\'s filters, and shows them', async () => {
    journal('market=XAUUSD&kind=bridge&day=2026-12-01&q=asia')
    await waitFor(() => expect(asked).toHaveLength(1))
    expect(Object.fromEntries(asked[0].searchParams)).toEqual({ market: 'XAUUSD', kind: 'bridge', day: '2026-12-01', q: 'asia',
                                                                 limit: '200' })
    expect(await screen.findByRole('combobox', { name: 'Market' })).toHaveValue('XAUUSD')
    expect(screen.getByRole('checkbox', { name: 'Bridge' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Machine' })).not.toBeChecked()
    expect(screen.getByLabelText('Day (NY)')).toHaveValue('2026-12-01')
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('asia')
  })

  it('writes each filter to the URL', async () => {
    const user = userEvent.setup()
    const { spy } = journal()
    await screen.findByRole('option', { name: 'US500' })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Market' }), 'XAUUSD')
    expect(spy).toHaveBeenLastCalledWith('market=XAUUSD')
    await user.click(screen.getByRole('checkbox', { name: 'Bridge' }))
    expect(spy).toHaveBeenLastCalledWith('market=XAUUSD&kind=bridge')
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'asia')
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith('market=XAUUSD&kind=bridge&q=asia'))
    await waitFor(() => expect(asked.at(-1)?.searchParams.get('q')).toBe('asia'))
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveAttribute('data-filter')     // the screen's `/` target
  })

  it('shows a change at once, before the router has updated the URL', async () => {
    const user = userEvent.setup()
    const onSearch = vi.fn()                                     // a router that hasn't caught up: the search stays ''
    const Wrapper = withQuery()
    render(<Wrapper><Journal search="" onSearch={onSearch} /></Wrapper>)
    await user.click(await screen.findByRole('checkbox', { name: 'Bridge' }))
    expect(screen.getByRole('checkbox', { name: 'Bridge' })).toBeChecked()
    expect(onSearch).toHaveBeenLastCalledWith('kind=bridge')
    await user.click(screen.getByRole('checkbox', { name: 'Control' }))
    expect(onSearch).toHaveBeenLastCalledWith('kind=bridge,control')     // built on the change, not on the stale URL
  })

  it('follows the URL when it changes by itself (back, a link)', async () => {
    const Wrapper = withQuery()
    const { rerender } = render(<Wrapper><Journal search="kind=bridge" onSearch={vi.fn()} /></Wrapper>)
    expect(await screen.findByRole('checkbox', { name: 'Bridge' })).toBeChecked()
    rerender(<Wrapper><Journal search="kind=exit" onSearch={vi.fn()} /></Wrapper>)
    expect(screen.getByRole('checkbox', { name: 'Exit' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Bridge' })).not.toBeChecked()
  })

  it('shows an order\'s filter, which one press clears', async () => {
    const user = userEvent.setup()
    const { spy } = journal('order=o2')
    await user.click(await screen.findByRole('button', { name: 'Clear the order filter o2' }))
    expect(spy).toHaveBeenLastCalledWith('')
  })

  it('renders only the rows in view past 500, and still counts them all', async () => {
    const many: JournalEntry[] = Array.from({ length: 600 }, (_, i) => ({
      ...JOURNAL[7], id: `m${i}`, at: new Date(Date.UTC(2026, 11, 1, 14) - i * 60_000).toISOString(),
    }))
    serve({ ...okJournal, data: { ...okJournal.data!, entries: many, total: 600 } })
    journal()
    await screen.findByText('600 entries')
    const shown = within(list()).getAllByRole('listitem').length
    expect(shown).toBeGreaterThan(0)
    expect(shown).toBeLessThan(100)
  })

  it('loads the older entries with the cursor', async () => {
    const user = userEvent.setup()
    const older = { ...JOURNAL[8], id: 'old', title: 'THESIS → FLAT', at: '2026-11-30T20:00:00Z' }
    serve((url) => url.searchParams.get('cursor') === 'c1'
      ? { ...okJournal, data: { ...okJournal.data!, entries: [older], next: null, total: 10 } }
      : { ...okJournal, data: { ...okJournal.data!, next: 'c1', total: 10 } })
    journal()
    await user.click(await screen.findByRole('button', { name: 'Older entries (1 more)' }))
    expect(await screen.findByText('THESIS → FLAT')).toBeInTheDocument()
    expect(asked.at(-1)?.searchParams.get('cursor')).toBe('c1')
    expect(screen.queryByRole('button', { name: /older entries/i })).toBeNull()
  })

  it('says what is missing when nothing was written yet', async () => {
    serve({ state: 'NO_DATA', as_of: null, source: okJournal.source, age_s: null, data: null,
            error: 'no journal yet: start python -m thesis_engine live (--broker mt5 for the demo)' })
    journal()
    expect(await screen.findByText(/no journal yet: start python -m thesis_engine live/)).toBeInTheDocument()
  })

  it('names a file it couldn\'t read, and shows the rest', async () => {
    serve({ ...okJournal, data: { ...okJournal.data!, sources: [
      { source: 'data/live/te_bridge.json', state: 'UNREADABLE', error: 'not JSON: Expecting value at line 1, column 1', entries: 0 },
    ] } })
    journal()
    expect(await screen.findByText(/can't read data\/live\/te_bridge\.json: not JSON/i)).toBeInTheDocument()
    expect(within(list()).getAllByRole('listitem')).toHaveLength(JOURNAL.length)
  })

  it('walks the rows with the arrows, and Enter picks one', async () => {
    const user = userEvent.setup()
    journal()
    await waitFor(() => expect(within(list()).getAllByRole('listitem')).toHaveLength(JOURNAL.length))
    row(/KILL done/).focus()
    await user.keyboard('{ArrowDown}')
    expect(row(/paper exit TP/)).toHaveFocus()
    await user.keyboard('{End}')
    expect(row(/FLAT → THESIS/)).toHaveFocus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(chains.at(-1)?.searchParams.get('market')).toBe('US500'))
  })
})

describe('the chain', () => {
  it('shows the chain of the entry picked, thesis to exit, each step with its time and reason', async () => {
    const user = userEvent.setup()
    const { spy } = journal()
    await user.click(await screen.findByRole('button', { name: /paper exit TP/ }))
    await waitFor(() => expect(chains).toHaveLength(1))
    expect(Object.fromEntries(chains[0].searchParams)).toEqual({ market: 'XAUUSD', order: 'o1', thesis: 'th-gold-call',
                                                                  at: '2026-12-01T14:00:00Z' })
    const pane = screen.getByRole('region', { name: /Chain/ })
    const steps = await within(pane).findAllByRole('listitem')
    expect(steps.map((s) => s.getAttribute('data-step'))).toEqual(['thesis', 'level', 'hand', 'order', 'fill', 'exit'])
    expect(steps[2]).toHaveTextContent(/Tue 08:25.*hand: swept the Asia low at 2685\.2.*waiting for the M1 CISD/)
    expect(steps[4]).toHaveTextContent(/paper filled at 2690\.1.*MT5 filled at 2690\.4, ticket 555/)
    expect(pane).toHaveTextContent('TP +2.10R')
    expect(spy).toHaveBeenLastCalledWith('entry=e-exit')
    expect(row(/paper exit TP/)).toHaveAttribute('aria-current', 'true')
  })

  it('opens the chart at the entry\'s time', async () => {
    const user = userEvent.setup()
    journal()
    await user.click(await screen.findByRole('button', { name: /paper exit TP/ }))
    expect(await screen.findByRole('link', { name: 'Open on chart' }))
      .toHaveAttribute('href', '/charts/XAUUSD?at=2026-12-01T14%3A00%3A00Z&order=o1')
  })

  it('takes the entry from the URL, and a machine move\'s chain stands at its time', async () => {
    journal('entry=e-armed')
    await waitFor(() => expect(chains).toHaveLength(1))
    expect(Object.fromEntries(chains[0].searchParams)).toEqual({ market: 'XAUUSD', thesis: 'th-gold-call',
                                                                  at: '2026-12-01T13:25:00Z' })
  })

  it('follows an order from a link: its chain, without picking a row', async () => {
    journal('order=o1')
    await waitFor(() => expect(chains).toHaveLength(1))
    expect(chains[0].searchParams.get('order')).toBe('o1')
    expect(chains[0].searchParams.get('market')).toBe('XAUUSD')
  })

  it('says a control action has no chain, and opens no chart', async () => {
    const user = userEvent.setup()
    journal()
    await user.click(await screen.findByRole('button', { name: /KILL done/ }))
    const pane = screen.getByRole('region', { name: /Chain/ })
    expect(pane).toHaveTextContent(/a control action: not part of a trade's chain/i)
    expect(within(pane).queryByRole('link', { name: 'Open on chart' })).toBeNull()
    expect(chains).toHaveLength(0)
  })

  it('asks to pick an entry until one is', async () => {
    journal()
    expect(await screen.findByText(/pick an entry to see its chain/i)).toBeInTheDocument()
  })
})

describe('the memory', () => {
  it('says it is off while AlgoRAG isn\'t running, and never recommends', async () => {
    const user = userEvent.setup()
    journal()
    await user.click(await screen.findByRole('button', { name: /paper exit TP/ }))
    const memory = screen.getByRole('region', { name: 'Memory' })
    expect(memory).toHaveTextContent('memory off: AlgoRAG isn\'t running (live-execution part 4)')
    expect(memory).toHaveTextContent(/evidence, never a recommendation/i)
  })
})

describe('the export', () => {
  it('downloads the filtered timeline as CSV', async () => {
    journal('market=XAUUSD&kind=bridge&entry=e-sent')
    const link = await screen.findByRole('link', { name: 'Export CSV' })
    expect(link).toHaveAttribute('href', '/api/journal.csv?market=XAUUSD&kind=bridge')
    expect(link).toHaveAttribute('download')
  })
})

describe('the screen', () => {
  it('is accessible, with a chain open', async () => {
    const user = userEvent.setup()
    const { container } = journal()
    await user.click(await screen.findByRole('button', { name: /paper exit TP/ }))
    await screen.findByRole('link', { name: 'Open on chart' })
    await expectAccessible(container)
  })
})
