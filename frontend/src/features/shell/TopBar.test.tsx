/** The top bar (frontend-suite Requirements 1.2, 3.3, 5.3, 16.1, 18.2): alive, which side, which broker, the clock. */
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it } from 'vitest'

import type { StatusEnvelope } from '@/api/client'
import { StreamContext, type StreamState } from '@/api/stream'
import { expectAccessible } from '@/test/axe'
import { noStatus, okControl, okMeta, okStatus } from '@/test/fixtures'
import { withQuery } from '@/test/render'
import { server } from '@/test/server'

import { TopBar } from './TopBar'

const NOW = new Date('2026-12-01T14:02:34Z')                  // Tuesday 09:02:34 New York
const status = (envelope: StatusEnvelope) => server.use(http.get('/api/live/status', () => HttpResponse.json(envelope)))
const meta = () => server.use(http.get('/api/meta', () => HttpResponse.json(okMeta)),
  http.get('/api/control', () => HttpResponse.json({ ...okControl, data: { ...okControl.data!, mode: 'RUNNING', ack: null, request: null } })))

function bar(stream: StreamState = { mode: 'live' }) {
  const Wrapper = withQuery()
  return render(<Wrapper><StreamContext.Provider value={stream}><TopBar now={NOW} /></StreamContext.Provider></Wrapper>)
}
const heartbeat = () => screen.getByTestId('heartbeat')

afterEach(() => {
  document.documentElement.removeAttribute('data-theme')
  localStorage.clear()
})

describe('the heartbeat', () => {
  it('shows the runner\'s last cycle in NY time and its age', async () => {
    meta(); status(okStatus)
    bar()
    await waitFor(() => expect(heartbeat()).toHaveAttribute('data-state', 'OK'))
    expect(heartbeat()).toHaveTextContent(/cycle Tue 09:02:11/)
    expect(heartbeat()).toHaveTextContent('23 s ago')
  })

  it('is STALE past its limit, and says so at once', async () => {
    meta(); status({ ...okStatus, state: 'STALE', age_s: 1571853 })
    bar()
    await waitFor(() => expect(heartbeat()).toHaveAttribute('data-state', 'STALE'))
    expect(heartbeat()).toHaveTextContent(/stale/i)
    expect(screen.getByRole('alert', { name: 'Runner' })).toHaveTextContent(/the runner's status is stale/i)
  })

  it('says there is no runner yet when nothing was written', async () => {
    meta(); status(noStatus)
    bar()
    await waitFor(() => expect(heartbeat()).toHaveAttribute('data-state', 'NO_DATA'))
    expect(heartbeat()).toHaveTextContent(/no runner yet/i)
  })

  it('says the API is offline when it does not answer, at once', async () => {
    meta(); server.use(http.get('/api/live/status', () => HttpResponse.error()))
    bar()
    await waitFor(() => expect(heartbeat()).toHaveAttribute('data-state', 'OFFLINE'))
    expect(heartbeat()).toHaveTextContent(/API offline/i)
    expect(screen.getByRole('alert', { name: 'Runner' })).toHaveTextContent(/isn't answering/i)
  })
})

describe('the side, the broker and the clock', () => {
  it('names the side\'s source: your calls', async () => {
    meta(); status(okStatus)
    bar()
    await waitFor(() => expect(screen.getByTestId('source')).toHaveTextContent(/your calls/i))
    expect(screen.getByTestId('source')).not.toHaveTextContent(/unvalidated/i)
  })

  it('marks a file source unvalidated', async () => {
    meta(); status({ ...okStatus, data: { ...okStatus.data!, source: 'FILE:data/research/theses/dis_theses.json', validated: false } })
    bar()
    await waitFor(() => expect(screen.getByTestId('source')).toHaveTextContent(/dis_theses\.json/))
    expect(screen.getByTestId('source')).toHaveTextContent(/unvalidated/i)
  })

  it('names the broker: MT5, or paper when nothing reaches a broker', async () => {
    meta(); status(okStatus)
    const { unmount } = bar()
    await waitFor(() => expect(screen.getByTestId('broker')).toHaveTextContent('MT5'))
    unmount()
    const paper = { ...okStatus.data!, broker: null, markets: okStatus.data!.markets.map((m) => ({ ...m, broker_events: null })) }
    status({ ...okStatus, data: paper })
    bar()
    await waitFor(() => expect(screen.getByTestId('broker')).toHaveTextContent(/paper/i))
  })

  it('masks the MT5 login to its last four digits', async () => {
    meta(); status({ ...okStatus, data: { ...okStatus.data!, login_tail: '4821' } })
    bar()
    await waitFor(() => expect(screen.getByTestId('broker')).toHaveTextContent('MT5 ••4821'))
    expect(screen.getByTestId('broker')).toHaveAccessibleName(/login ending 4821/)
  })

  it('shows the NY clock, the trading day and the engine\'s window', async () => {
    meta(); status(okStatus)
    bar()
    expect(screen.getByTestId('clock')).toHaveTextContent('Tue 09:02 NY')
    await waitFor(() => expect(screen.getByTestId('window')).toHaveTextContent(/v1 window open · closes 12:00/i))
    expect(screen.getByTestId('clock')).toHaveTextContent('trading day Tue 1 Dec')
  })
})

describe('the stream and the controls', () => {
  it.each([
    [{ mode: 'live' } as StreamState, /stream live/i],
    [{ mode: 'connecting' } as StreamState, /stream connecting/i],
    [{ mode: 'reconnecting', retryInS: 5 } as StreamState, /reconnecting · retry in 5 s · polling every 15 s/i],
    [{ mode: 'polling', retryInS: 30 } as StreamState, /stream down · polling every 15 s/i],
  ])('shows the stream %o', async (state, text) => {
    meta(); status(okStatus)
    bar(state)
    expect(screen.getByTestId('stream')).toHaveTextContent(text)
  })

  it('holds pause and the kill switch, one press away on every screen', async () => {
    meta(); status(okStatus)
    bar()
    expect(await screen.findByRole('button', { name: 'Pause entries' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Kill/ })).toBeInTheDocument()
    expect(screen.queryByText(/no kill switch yet/i)).toBeNull()
  })

  it('re-applies the saved theme once mounted, in case a render from scratch dropped it from <html>', async () => {
    localStorage.setItem('ait-theme', 'light')
    meta(); status(okStatus)
    bar()
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-theme', 'light'))
    expect(screen.getByRole('combobox', { name: 'Theme' })).toHaveValue('light')
  })

  it('switches the theme and keeps it', async () => {
    const user = userEvent.setup()
    meta(); status(okStatus)
    bar()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Theme' }), 'solarized')
    expect(document.documentElement).toHaveAttribute('data-theme', 'solarized')
    expect(localStorage.getItem('ait-theme')).toBe('solarized')
  })

  it('is accessible', async () => {
    meta(); status(okStatus)
    const { container } = bar({ mode: 'reconnecting', retryInS: 2 })
    await waitFor(() => expect(heartbeat()).toHaveAttribute('data-state', 'OK'))
    await expectAccessible(container)
  })
})
