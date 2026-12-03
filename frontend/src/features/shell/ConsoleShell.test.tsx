/**
 * The shell (frontend-suite Requirements 1.1, 1.4, 1.5): one frame for every screen, the keys, and no key that
 * changes trading.
 */
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Source } from '@/api/stream'
import { writePref } from '@/lib/prefs'
import { setDisplayZone } from '@/lib/time'
import { expectAccessible } from '@/test/axe'
import { okControl, okMeta, okStatus } from '@/test/fixtures'
import { testQueryClient } from '@/test/render'
import { server } from '@/test/server'

import { ConsoleShell } from './ConsoleShell'
import { ScreenPlaceholder } from './ScreenPlaceholder'

const quiet = (): Source => ({ onopen: null, onmessage: null, onerror: null, close: () => {} })

function shell(navigate = vi.fn(), pathname = '/') {
  render(
    <ConsoleShell queryClient={testQueryClient()} connect={quiet} navigate={navigate} pathname={pathname}
      now={new Date('2026-12-01T14:02:34Z')}>
      <label>Filter <input data-filter /></label>
      <p>the screen</p>
    </ConsoleShell>,
  )
  return navigate
}

beforeEach(() => {
  server.use(http.get('/api/meta', () => HttpResponse.json(okMeta)),
    http.get('/api/control', () => HttpResponse.json(okControl)),
    http.get('/api/live/status', () => HttpResponse.json(okStatus)))
})

describe('the display zone', () => {
  afterEach(() => {
    localStorage.clear()
    setDisplayZone('ny')
  })

  it("shows the clock in the saved zone, the trading day still New York's, and follows a change", async () => {
    localStorage.setItem('ait-time-zone', 'nairobi')
    shell()
    await waitFor(() => expect(screen.getByTestId('clock')).toHaveTextContent('Tue 17:02 EAT'))
    expect(screen.getByTestId('clock')).toHaveTextContent('trading day Tue 1 Dec')    // 09:02 New York
    act(() => { writePref('ait-time-zone', 'utc') })
    await waitFor(() => expect(screen.getByTestId('clock')).toHaveTextContent('Tue 14:02 UTC'))
    expect(screen.getByTestId('clock')).toHaveTextContent('trading day Tue 1 Dec')
  })
})

describe('the density', () => {
  it('applies the saved one once mounted: hydrating <html> drops what the boot script set', async () => {
    localStorage.setItem('ait-density', 'compact')
    shell()
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-density', 'compact'))
    localStorage.clear()
    document.documentElement.removeAttribute('data-density')
  })
})

describe('the shell', () => {
  it('frames the screen with the top bar and the rail, and a way to skip to it', async () => {
    shell()
    expect(screen.getByRole('banner')).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Screens' })).toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveTextContent('the screen')
    expect(screen.getByRole('link', { name: 'Skip to the screen' })).toHaveAttribute('href', '#main')
    await waitFor(() => expect(screen.getByTestId('heartbeat')).toHaveAttribute('data-state', 'OK'))
  })

  it('goes to a screen with its number, the market kept where it has one', async () => {
    const user = userEvent.setup()
    const navigate = shell(vi.fn(), '/charts/EURUSD')
    await user.keyboard('5')
    expect(navigate).toHaveBeenLastCalledWith('/hands')
    await user.keyboard('4')
    expect(navigate).toHaveBeenLastCalledWith('/map/EURUSD')
  })

  it('takes the first market from the API when the URL has none', async () => {
    const user = userEvent.setup()
    const navigate = shell()
    await waitFor(() => expect(screen.getByRole('link', { name: /Charts/ })).toHaveAttribute('href', '/charts/XAUUSD'))
    await user.keyboard('2')
    expect(navigate).toHaveBeenLastCalledWith('/charts/XAUUSD')
  })

  it('leaves the keys alone while typing, and with a modifier', async () => {
    const user = userEvent.setup()
    const navigate = shell()
    await user.click(screen.getByRole('textbox', { name: 'Filter' }))
    await user.keyboard('5?')
    await user.click(screen.getByRole('main'))
    await user.keyboard('{Control>}5{/Control}{Alt>}5{/Alt}')
    expect(navigate).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('focuses the screen\'s filter with /', async () => {
    const user = userEvent.setup()
    shell()
    await user.keyboard('/')
    expect(screen.getByRole('textbox', { name: 'Filter' })).toHaveFocus()
  })

  it('lists the keys with ?, and Esc closes the list', async () => {
    const user = userEvent.setup()
    shell()
    await user.keyboard('?')
    const help = screen.getByRole('dialog', { name: 'Keys' })
    expect(help).toHaveTextContent('Command')
    expect(help).toHaveTextContent(/no key changes trading/i)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('has no key that changes trading: every key sends reads only', async () => {
    const user = userEvent.setup()
    const methods: string[] = []
    server.events.on('request:start', ({ request }) => { methods.push(request.method) })
    shell()
    await waitFor(() => expect(methods.length).toBeGreaterThan(0))
    await user.keyboard('abcdefghijklmnopqrstuvwxyz0123456789{Enter} {Delete}{Backspace}{Escape}')
    await user.keyboard('{Escape}')
    expect(methods.every((m) => m === 'GET')).toBe(true)
    server.events.removeAllListeners()
  })

  it('is accessible', async () => {
    shell()
    await waitFor(() => expect(screen.getByTestId('heartbeat')).toHaveAttribute('data-state', 'OK'))
    await expectAccessible(document.body)
  })
})

describe('a screen not built yet', () => {
  it('is named by its heading, and says which task builds it and what it will show', async () => {
    const { container } = render(<ScreenPlaceholder screen="charts" market="EURUSD" />)
    expect(screen.getByRole('heading', { level: 1, name: 'Charts · EURUSD' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Not built yet' })).toBeInTheDocument()
    expect(screen.getByText(/arrives with task 486/i)).toBeInTheDocument()
    await expectAccessible(container)
  })
})
