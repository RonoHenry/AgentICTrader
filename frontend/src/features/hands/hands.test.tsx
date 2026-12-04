/**
 * The Hands screen (frontend-suite task 478, Requirement 9): what the bridge decided, what the broker holds, and the
 * account against its limits, read-only.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import type { BrokerBook } from '@/api/client'
import { expectAccessible } from '@/test/axe'
import { okAccount, okBridge, okLedger, okLimits, okMeta, okStatus } from '@/test/fixtures'
import { withQuery } from '@/test/render'
import { server } from '@/test/server'

import { AccountView } from './AccountView'
import { DecisionsTable } from './DecisionsTable'
import { KNOWN_DIVERGENCES } from './divergence'
import { HandsScreen } from './HandsScreen'
import { LimitsView } from './LimitsView'
import { PaperOnlyList } from './PaperOnlyList'
import { TradesTable } from './TradesTable'

const DIGITS = okMeta.data!.digits
const LIMITS = okLimits.data!

describe('the account', () => {
  it('shows each meter against its limit, at its level', () => {
    render(<AccountView account={{ ...okAccount.data!, daily_dd_pct: 0.6, weekly_dd_pct: 5.1, open_trades: 3 }} limits={LIMITS} />)
    expect(screen.getByRole('meter', { name: 'Daily drawdown' })).toHaveAttribute('data-level', 'low')
    expect(screen.getByRole('meter', { name: 'Weekly drawdown' })).toHaveAttribute('data-level', 'high')
    expect(screen.getByRole('meter', { name: 'Open trades' })).toHaveAttribute('data-level', 'at_limit')
    expect(screen.getByRole('meter', { name: 'Daily drawdown' })).toHaveAttribute('aria-valuetext', '0.60% of 3.00%')
  })

  it('shows the balance, the equity and the budget a trade risks', () => {
    render(<AccountView account={okAccount.data!} limits={LIMITS} />)
    expect(screen.getByText('$9,950.00')).toBeInTheDocument()
    expect(screen.getByText('$9,890.00')).toBeInTheDocument()
    expect(screen.getByText('$100.00')).toBeInTheDocument()
    expect(screen.getByText(/1\.00% of the first balance, \$10,000\.00/)).toBeInTheDocument()
  })

  it('says the budget is not known without the runner\'s risk', () => {
    render(<AccountView account={{ ...okAccount.data!, budget: null, risk_per_trade: null }} limits={LIMITS} />)
    expect(screen.getByText(/not known: the runner's --risk isn't in its status/i)).toBeInTheDocument()
  })

  it('is accessible', async () => {
    const { container } = render(<AccountView account={okAccount.data!} limits={LIMITS} />)
    await expectAccessible(container)
  })
})

describe('the limits', () => {
  it('are shown read-only, from the risk gate\'s code', () => {
    const { container } = render(<LimitsView limits={LIMITS} />)
    expect(screen.getByText('3.00%')).toBeInTheDocument()
    expect(screen.getByText('6.00%')).toBeInTheDocument()
    expect(screen.getByText('one per market')).toBeInTheDocument()
    expect(screen.getByText(/the Console doesn't change them/i)).toBeInTheDocument()
    expect(container.querySelectorAll('input, select, textarea, button')).toHaveLength(0)
  })
})

const BOOK: BrokerBook = {
  trades: [
    { ...okLedger.data!.trades[0], trade_id: '601', order_id: 'o9', market: 'US500', tickets: ['601', '602'], split: true,
      break_even: true, fill: 6041.2, stop: 6018.0, target: 6120.0, diverged: [] },
    { ...okLedger.data!.trades[0], trade_id: '444', order_id: 'o4', market: 'EURUSD', direction: 'SHORT', status: 'CLOSED',
      fill: 1.04981, stop: 1.0577, target: 1.0412, exit_reason: 'CLOSED', result_r: null, result_money: null,
      result_note: 'no exit in the ledger: it closed before the ledger recorded exits (task 497)', diverged: [] },
    { ...okLedger.data!.trades[0], trade_id: '333', order_id: 'o3', market: 'GBPUSD', status: 'CLOSED', result_r: 2.4,
      result_money: 240, result_note: null, diverged: [] },
    okLedger.data!.trades[0],
  ],
  paper_only: okLedger.data!.paper_only,
}

describe('the broker\'s trades', () => {
  it('show split tickets, break-even and each trade\'s levels at its digits', () => {
    render(<TradesTable book={BOOK} digits={DIGITS} />)
    const split = screen.getByRole('row', { name: /US500/ })
    expect(within(split).getByText('part + rest')).toBeInTheDocument()
    expect(within(split).getByText('601 · 602')).toBeInTheDocument()
    expect(within(split).getByText('moved')).toBeInTheDocument()
    expect(within(split).getByText('6041.20')).toBeInTheDocument()
    const single = screen.getByRole('row', { name: /XAUUSD/ })
    expect(within(single).getByText('single')).toBeInTheDocument()
    expect(within(single).getByText('no partial')).toBeInTheDocument()
    expect(within(screen.getByRole('row', { name: /EURUSD/ })).getByText('1.04981')).toBeInTheDocument()
  })

  it('show a closed trade\'s result, or say why there is none yet', () => {
    render(<TradesTable book={BOOK} digits={DIGITS} />)
    expect(within(screen.getByRole('row', { name: /GBPUSD/ })).getByText('+2.40R')).toBeInTheDocument()
    expect(within(screen.getByRole('row', { name: /GBPUSD/ })).getByText('$240.00')).toBeInTheDocument()
    const eur = screen.getByRole('row', { name: /EURUSD/ })
    expect(within(eur).getByTitle(/no exit in the ledger: it closed before the ledger recorded exits/)).toBeInTheDocument()
  })

  it('flag DIVERGED with each reason and the known divergences', () => {
    render(<TradesTable book={BOOK} digits={DIGITS} />)
    const gold = screen.getByRole('row', { name: /XAUUSD/ })
    const flag = within(gold).getByText('DIVERGED').closest('[title]')!
    expect(flag.getAttribute('title')).toMatch(/FILL: paper filled at 2690\.1/)
    expect(flag.getAttribute('title')).toContain(KNOWN_DIVERGENCES)
    expect(KNOWN_DIVERGENCES).toMatch(/break-even moves up to a minute after the partial/)
    expect(within(screen.getByRole('row', { name: /US500/ })).getByText('=')).toBeInTheDocument()   // agrees with paper
  })

  it('list the paper trades the broker never got, with why', () => {
    render(<PaperOnlyList items={okLedger.data!.paper_only} digits={DIGITS} />)
    const item = screen.getByRole('listitem')
    expect(item).toHaveTextContent('US500')
    expect(item).toHaveTextContent('REFUSED · IN_TRADE')
    expect(item).toHaveTextContent('+3.10R')
  })

  it('are accessible', async () => {
    const { container } = render(<div><TradesTable book={BOOK} digits={DIGITS} /><PaperOnlyList items={BOOK.paper_only} digits={DIGITS} /></div>)
    await expectAccessible(container)
  })
})

describe('the bridge\'s decisions', () => {
  it('are listed newest first, with each code written out', () => {
    render(<DecisionsTable decisions={okBridge.data!} />)
    const rows = screen.getAllByRole('row').slice(1)
    expect(rows.map((r) => within(r).getAllByRole('cell')[2].textContent)).toEqual(['o3', 'o2', 'o1'])
    expect(within(rows[1]).getByText('REFUSED · IN_TRADE')).toBeInTheDocument()
    expect(within(rows[0]).getByText('Tue 08:55:00')).toBeInTheDocument()
  })

  it('filter by the decision and by the reason', async () => {
    const user = userEvent.setup()
    render(<DecisionsTable decisions={okBridge.data!} />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Decision' }), 'REFUSED')
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(1)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Decision' }), 'ALL')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Reason' }), 'STALE')
    const rows = screen.getAllByRole('row').slice(1)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('MISSED')
  })

  it('say so when a filter leaves nothing', async () => {
    const user = userEvent.setup()
    render(<DecisionsTable decisions={okBridge.data!.filter((d) => d.event !== 'MISSED')} />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Reason' }), 'IN_TRADE')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Decision' }), 'SENT')
    expect(screen.getByText(/no decision matches/i)).toBeInTheDocument()
  })

  it('mark the first filter for the / key', () => {
    render(<DecisionsTable decisions={okBridge.data!} />)
    expect(screen.getByRole('combobox', { name: 'Decision' })).toHaveAttribute('data-filter')
  })

  it('are accessible', async () => {
    const { container } = render(<DecisionsTable decisions={okBridge.data!} />)
    await expectAccessible(container)
  })
})

describe('the screen', () => {
  function serve(account = okAccount) {
    server.use(http.get('/api/hands/account', () => HttpResponse.json(account)),
      http.get('/api/hands/limits', () => HttpResponse.json(okLimits)),
      http.get('/api/hands/ledger', () => HttpResponse.json(okLedger)),
      http.get('/api/hands/bridge', () => HttpResponse.json(okBridge)),
      http.get('/api/meta', () => HttpResponse.json(okMeta)),
      http.get('/api/live/status', () => HttpResponse.json(okStatus)))
  }

  it('puts it together under its heading', async () => {
    serve()
    const Wrapper = withQuery()
    const { container } = render(<Wrapper><HandsScreen /></Wrapper>)
    expect(screen.getByRole('heading', { level: 1, name: 'Hands' })).toBeInTheDocument()
    for (const name of ['Account', 'Limits', 'Broker trades', 'Bridge decisions']) {
      await waitFor(() => expect(screen.getByRole('region', { name })).toHaveAttribute('data-state', 'OK'))
    }
    expect(screen.getByRole('meter', { name: 'Daily drawdown' })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Broker trades' })).getByRole('row', { name: /XAUUSD/ })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Bridge decisions' })).getAllByRole('row')).toHaveLength(4)
    await expectAccessible(container)
  })

  it('says what is missing when the broker side hasn\'t written yet', async () => {
    serve({ state: 'NO_DATA', as_of: null, source: 'data/live/te_mt5_account.json', age_s: null, data: null,
            error: 'no account yet: python -m thesis_engine live --broker mt5 writes data/live/te_mt5_account.json' })
    const Wrapper = withQuery()
    render(<Wrapper><HandsScreen /></Wrapper>)
    await waitFor(() => expect(screen.getByRole('region', { name: 'Account' })).toHaveAttribute('data-state', 'NO_DATA'))
    expect(screen.getByText(/--broker mt5 writes data\/live\/te_mt5_account.json/)).toBeInTheDocument()
  })
})
