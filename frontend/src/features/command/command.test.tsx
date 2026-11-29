/**
 * The Command screen (frontend-suite task 477, Requirement 4): the loop now, market by market, with the paper and the
 * broker side by side, the broker's sync, the day's news and the alerts.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import type { MarketStatus, StatusEnvelope } from '@/api/client'
import { expectAccessible } from '@/test/axe'
import { okCalendar, okControl, okLedger, okMeta, okStatus, uncoveredCalendar } from '@/test/fixtures'
import { withQuery } from '@/test/render'
import { server } from '@/test/server'

import { alertsFrom } from './alerts'
import { AlertsFeed } from './AlertsFeed'
import { BrokerSync } from './BrokerSync'
import { CalendarDayView } from './CalendarDay'
import { CommandScreen } from './CommandScreen'
import { LoopStrip, loopRoles } from './LoopStrip'
import { MarketsTable } from './MarketsTable'

const NOW = new Date('2026-12-01T14:05:00Z')
const DIGITS = okMeta.data!.digits
const market = (over: Partial<MarketStatus>): MarketStatus => ({
  market: 'XAUUSD', state: 'FLAT', why: 'no call live: with no thesis nothing runs', theses: [], new: [], last: null,
  paper_trades: [], broker_events: null, broker_trade: null, ...over,
})

describe('the markets', () => {
  it('shows every machine state in words, with its reason', () => {
    const states = ['FLAT', 'THESIS', 'AT_LEVEL', 'ARMED', 'IN_TRADE', 'SPENT'] as const
    render(<MarketsTable markets={states.map((s, i) => market({ market: `M${i}`, state: s, why: `why ${s}` }))}
                         digits={DIGITS} onOpen={() => {}} />)
    for (const s of states) {
      expect(screen.getByText(s.replace('_', ' '))).toBeInTheDocument()
      expect(screen.getByText(`why ${s}`)).toBeInTheDocument()
    }
  })

  it('shows FLAT with the runner\'s reason as a normal state, not an error', () => {
    render(<MarketsTable markets={[market({})]} digits={DIGITS} onOpen={() => {}} />)
    const row = screen.getByRole('row', { name: /XAUUSD/ })
    expect(within(row).getByText('no call live: with no thesis nothing runs')).toBeInTheDocument()
    expect(within(row).queryByText(/error|unreadable|offline/i)).toBeNull()
  })

  it('shows the thesis held, its levels at the market\'s digits and its window in NY time', () => {
    render(<MarketsTable markets={[okStatus.data!.markets[0]]} digits={DIGITS} onOpen={() => {}} />)
    const row = screen.getByRole('row', { name: /XAUUSD/ })
    expect(within(row).getByText('BULLISH')).toBeInTheDocument()
    expect(within(row).getByText('2712.400')).toBeInTheDocument()                    // gold: 3 digits
    expect(within(row).getByText('2655.000')).toBeInTheDocument()
    expect(within(row).getByText(/until Fri 17:00/)).toBeInTheDocument()
  })

  it('shows the last move with its NY time', () => {
    render(<MarketsTable markets={[market({ state: 'ARMED', last: { at: '2026-12-01T13:58:00Z', frm: 'AT_LEVEL', to: 'ARMED',
      reason: 'M1 CISD' } })]} digits={DIGITS} onOpen={() => {}} />)
    expect(screen.getByText('Tue 08:58')).toBeInTheDocument()
    expect(screen.getByText('AT LEVEL → ARMED')).toBeInTheDocument()
  })

  it('shows the paper and the broker side by side, and DIVERGED where they differ', () => {
    const rows = [market({ market: 'XAUUSD', state: 'IN_TRADE', broker_events: [] }),
                  market({ market: 'US500', paper_trades: [{ direction: 'LONG', fill: 6041, stop: 6018, target: 6120,
                    reason: 'TP', net_r: 3.1, filled_at: null, closed_at: '2026-12-01T12:00:00Z' }], broker_events: [] })]
    render(<MarketsTable markets={rows} digits={DIGITS} onOpen={() => {}} book={okLedger.data!} />)
    const gold = screen.getByRole('row', { name: /XAUUSD/ })
    expect(within(gold).getByText('open')).toBeInTheDocument()                     // paper: in trade
    expect(within(gold).getByText(/OPEN/)).toBeInTheDocument()                     // broker: the ledger's trade
    const diverged = within(gold).getByText('DIVERGED')
    expect(diverged.closest('[title]')).toHaveAttribute('title', expect.stringMatching(/FILL: paper filled/))
    const index = screen.getByRole('row', { name: /US500/ })
    expect(within(index).getByText('+3.10R')).toBeInTheDocument()
    expect(within(index).getByText('DIVERGED')).toBeInTheDocument()                // the broker never got it
  })

  it('says paper only when nothing reaches a broker', () => {
    render(<MarketsTable markets={[market({ state: 'ARMED' })]} digits={DIGITS} onOpen={() => {}} />)
    expect(within(screen.getByRole('row', { name: /XAUUSD/ })).getByText('paper only')).toBeInTheDocument()
  })

  it('opens a market\'s chart', async () => {
    const onOpen = vi.fn()
    render(<MarketsTable markets={[market({})]} digits={DIGITS} onOpen={onOpen} />)
    screen.getByRole('row', { name: /XAUUSD/ }).click()
    expect(onOpen).toHaveBeenCalledWith('XAUUSD')
  })

  it('is accessible', async () => {
    const { container } = render(<MarketsTable markets={okStatus.data!.markets} digits={DIGITS} onOpen={() => {}}
                                               book={okLedger.data!} />)
    await expectAccessible(container)
  })
})

describe('the broker\'s sync', () => {
  it('lists what the last cycle\'s sync found', () => {
    render(<BrokerSync events={[{ event: 'FILLED', instrument: 'US500', setup_id: 'o9', trade_id: '601', tickets: [601, 602] }]} toBroker />)
    expect(screen.getByText('FILLED')).toBeInTheDocument()
    expect(screen.getByText(/US500/)).toBeInTheDocument()
  })

  it('says so when nothing changed, and when nothing reaches a broker', () => {
    const { rerender } = render(<BrokerSync events={[]} toBroker />)
    expect(screen.getByText(/nothing changed at the broker/i)).toBeInTheDocument()
    rerender(<BrokerSync events={[]} toBroker={false} />)
    expect(screen.getByText(/paper only/i)).toBeInTheDocument()
  })
})

describe('the day\'s news', () => {
  it('lists the high-impact releases in NY time, with the markets they move', () => {
    render(<CalendarDayView day={okCalendar.data!} />)
    expect(screen.getByText('08:30')).toBeInTheDocument()
    expect(screen.getByText('CPI m/m')).toBeInTheDocument()
    expect(screen.getByText(/USD · all 8 markets/)).toBeInTheDocument()
    expect(screen.getByText(/no news blackout/)).toBeInTheDocument()
  })

  it('says when the day is past the calendar, and how to bring it up to date', () => {
    render(<CalendarDayView day={uncoveredCalendar} />)
    expect(screen.getByText(/the calendar ends Fri 16 Oct 2026/i)).toBeInTheDocument()
    expect(screen.getByText(/python -m algo_research calendar --import/)).toBeInTheDocument()
  })

  it('says there is nothing high-impact when the day is covered and quiet', () => {
    render(<CalendarDayView day={{ ...okCalendar.data!, events: [] }} />)
    expect(screen.getByText(/no high-impact release/i)).toBeInTheDocument()
  })
})

describe('the alerts', () => {
  it('come from each state change, each refused or missed order, a stale runner and each control done', () => {
    const status: StatusEnvelope = { ...okStatus, state: 'STALE', data: { ...okStatus.data!, markets: [
      { ...okStatus.data!.markets[0], broker_events: [{ event: 'REFUSED', reason: 'IN_TRADE', order_id: 'o2', trade_id: null },
                                                       { event: 'CLOSE_FAILED', reason: 'TIME', order_id: 'o1', trade_id: '555' }] }] } }
    const alerts = alertsFrom(status, okControl)
    const byText = (t: RegExp) => alerts.find((a) => t.test(a.text))!
    expect(byText(/XAUUSD AT LEVEL → ARMED/).tone).toBe('info')
    expect(byText(/REFUSED · IN_TRADE/).tone).toBe('warn')
    expect(byText(/CLOSE_FAILED/).tone).toBe('crit')
    expect(byText(/stale/).tone).toBe('crit')
    expect(byText(/KILL done by the runner/).tone).toBe('crit')
    expect(byText(/REFUSED/).href).toBe('/journal?order=o2')
    expect(alerts.map((a) => a.at)).toEqual([...alerts.map((a) => a.at)].sort().reverse())   // newest first
  })

  it('are a polite live log, each linking to the Journal', async () => {
    const { container } = render(<AlertsFeed alerts={alertsFrom(okStatus, okControl)} />)
    const log = screen.getByRole('log', { name: 'Alerts' })
    expect(log).toHaveAttribute('aria-live', 'polite')
    expect(within(log).getAllByRole('link', { name: /journal/i })[0]).toHaveAttribute('href', expect.stringMatching(/^\/journal/))
    await expectAccessible(container)
  })

  it('say there are none yet', () => {
    render(<AlertsFeed alerts={[]} />)
    expect(screen.getByText(/no alerts yet/i)).toBeInTheDocument()
  })
})

describe('the loop', () => {
  it('says which role is real: the map unvalidated, the compass yours, the hands running, the rest not built', () => {
    const roles = loopRoles(okStatus.data!)
    expect(roles.map((r) => [r.id, r.state])).toEqual([
      ['map', 'unvalidated'], ['compass', 'live'], ['hands', 'live'], ['memory', 'not built'], ['learn', 'not built']])
    expect(roles[1].note).toBe('1 of 2 markets with a live call')
    expect(roles[2].note).toMatch(/MT5/)
  })

  it('follows the source, the control and a missing runner', () => {
    const file = loopRoles({ ...okStatus.data!, source: 'FILE:data/research/theses/dis_theses.json', validated: false })
    expect(file[1].state).toBe('unvalidated')
    expect(file[0].note).toMatch(/feeds the runner/)
    expect(loopRoles({ ...okStatus.data!, source: 'NONE' })[1].state).toBe('off')
    expect(loopRoles({ ...okStatus.data!, control: { mode: 'HALTED', seq: 3 } })[2].state).toBe('halted')
    expect(loopRoles(null).map((r) => r.state)).toEqual(['unvalidated', 'off', 'off', 'not built', 'not built'])
  })

  it('is drawn as one strip, in order', async () => {
    const { container } = render(<LoopStrip status={okStatus.data!} />)
    const strip = screen.getByRole('list', { name: 'The loop' })
    expect(within(strip).getAllByRole('listitem').map((li) => within(li).getByText(/^(Map|Compass|Hands|Memory|Learn)$/)
      .textContent)).toEqual(['Map', 'Compass', 'Hands', 'Memory', 'Learn'])
    await expectAccessible(container)
  })
})

describe('the screen', () => {
  function serve(status: StatusEnvelope = okStatus) {
    server.use(http.get('/api/live/status', () => HttpResponse.json(status)),
      http.get('/api/meta', () => HttpResponse.json(okMeta)),
      http.get('/api/hands/ledger', () => HttpResponse.json(okLedger)),
      http.get('/api/calendar', () => HttpResponse.json(okCalendar)),
      http.get('/api/control', () => HttpResponse.json(okControl)))
  }

  it('puts it together under its heading', async () => {
    serve()
    const Wrapper = withQuery()
    const { container } = render(<Wrapper><CommandScreen onOpen={() => {}} /></Wrapper>)
    expect(screen.getByRole('heading', { level: 1, name: 'Command' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('row', { name: /XAUUSD/ })).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('CPI m/m')).toBeInTheDocument())
    expect(screen.getByRole('region', { name: 'Markets' })).toHaveAttribute('data-state', 'OK')
    expect(screen.getByRole('log', { name: 'Alerts' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText(/KILL done by the runner/)).toBeInTheDocument())
    await expectAccessible(container)
  })

  it('says what is missing when the runner has written nothing', async () => {
    serve({ state: 'NO_DATA', as_of: null, source: 'data/research/thesis_engine/live/status.json', age_s: null,
            data: null, error: 'no status yet: start python -m thesis_engine live' })
    const Wrapper = withQuery()
    render(<Wrapper><CommandScreen onOpen={() => {}} /></Wrapper>)
    await waitFor(() => expect(screen.getByRole('region', { name: 'Markets' })).toHaveAttribute('data-state', 'NO_DATA'))
    expect(screen.getAllByText(/python -m thesis_engine live/).length).toBeGreaterThan(0)
  })
})

vi.mock('@/lib/useNow', () => ({ useNow: () => NOW }))
