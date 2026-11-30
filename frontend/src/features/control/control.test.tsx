/**
 * Pause and the kill switch in the Console (frontend-suite task 479, Requirement 10): one press to pause, two to kill,
 * and the runner's answer shown as it comes, or its silence after 15 seconds.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import type { ControlEnvelope, ControlState } from '@/api/client'
import { expectAccessible } from '@/test/axe'
import { okLedger } from '@/test/fixtures'
import { withQuery } from '@/test/render'
import { server } from '@/test/server'

import { ControlBar } from './ControlBar'
import { controlPhase } from './phase'
import { HaltBanner } from './HaltBanner'

const NOW = new Date('2026-12-01T14:05:00Z')
const at = (secondsAgo: number) => new Date(NOW.getTime() - secondsAgo * 1000).toISOString()
const running: ControlState = { mode: 'RUNNING', seq: 0, pending: null, request: null, ack: null }
const request = (seq: number, action: string, secondsAgo: number) => ({ seq, action, at: at(secondsAgo), by: 'console', note: null })
const ack = (seq: number, action: string, mode: string, secondsAgo: number, extra = {}) =>
  ({ seq, action, at: at(secondsAgo), mode, closed: [], cancelled: [], failed: [], error: null, ...extra })
const envelope = (data: ControlState): ControlEnvelope =>
  ({ state: 'OK', as_of: null, source: 'data/live/te_control.json + te_control_ack.json', age_s: null, error: null, data })

function serve(state: ControlState, sent: unknown[] = [], answer?: (body: { action: string }) => Response) {
  let current = state
  server.use(
    http.get('/api/control', () => HttpResponse.json(envelope(current))),
    http.get('/api/hands/ledger', () => HttpResponse.json(okLedger)),
    http.post('/api/control', async ({ request: r }) => {
      const body = (await r.json()) as { action: string; note?: string | null }
      sent.push({ ...body, header: r.headers.get('X-Console') })
      if (answer) return answer(body)
      const req = { seq: current.seq + 1, action: body.action, at: NOW.toISOString(), by: 'console', note: body.note ?? null }
      current = { ...current, pending: req, request: req }
      return HttpResponse.json({ state: 'OK', as_of: NOW.toISOString(), source: 'data/live/te_control.json', age_s: 0, error: null, data: req })
    }),
  )
  return sent
}

function bar() {
  const Wrapper = withQuery()
  return render(<Wrapper><ControlBar now={NOW} /></Wrapper>)
}

describe('the phase of the last request', () => {
  it('is idle with nothing asked', () => {
    expect(controlPhase(running, NOW).kind).toBe('idle')
  })

  it('waits for the runner up to 15 s, then says it has not answered', () => {
    const asked = (s: number): ControlState => ({ ...running, pending: request(1, 'KILL', s), request: request(1, 'KILL', s) })
    expect(controlPhase(asked(14), NOW).kind).toBe('pending')
    expect(controlPhase(asked(16), NOW).kind).toBe('no_answer')
    expect(controlPhase(asked(16), null).kind).toBe('pending')            // no clock yet: never claim silence
  })

  it('is done, failed or refused by the runner\'s acknowledgement', () => {
    const done: ControlState = { mode: 'HALTED', seq: 1, pending: null, request: request(1, 'KILL', 40), ack: ack(1, 'KILL', 'HALTED', 30) }
    expect(controlPhase(done, NOW).kind).toBe('done')
    const failed = { ...done, ack: ack(1, 'KILL', 'HALTED', 30, { failed: [{ trade_id: '555', ticket: '555', market: 'XAUUSD', error: 'market closed' }] }) }
    expect(controlPhase(failed, NOW).kind).toBe('failed')
    const refused = { ...done, mode: 'RUNNING' as const, ack: ack(1, 'SELL', 'RUNNING', 30, { error: 'unknown action' }) }
    expect(controlPhase(refused, NOW).kind).toBe('refused')
    expect(controlPhase({ ...done, ack: ack(1, 'KILL', 'HALTED', 600) }, NOW).kind).toBe('idle')   // old news
  })
})

describe('pause', () => {
  it('is one press, sent with the Console\'s header, and said politely', async () => {
    const user = userEvent.setup()
    const sent = serve(running)
    bar()
    await user.click(await screen.findByRole('button', { name: 'Pause entries' }))
    await waitFor(() => expect(sent).toEqual([{ action: 'PAUSE', note: null, header: '1' }]))
    await waitFor(() => expect(screen.getByRole('status', { name: 'Control' })).toHaveTextContent(/pause requested/i))
  })

  it('while a request waits, only Kill can be pressed', async () => {
    serve({ ...running, pending: request(1, 'PAUSE', 3), request: request(1, 'PAUSE', 3) })
    bar()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pause entries' })).toBeDisabled())
    expect(screen.getByRole('button', { name: /^Kill/ })).toBeEnabled()
    expect(screen.getByTestId('control-phase')).toHaveTextContent(/PAUSE requested .* waiting for the runner/)
  })

  it('offers Resume while paused or halted', async () => {
    serve({ ...running, mode: 'PAUSED', seq: 1, ack: ack(1, 'PAUSE', 'PAUSED', 300) })
    const { unmount } = bar()
    expect(await screen.findByRole('button', { name: 'Resume' })).toBeEnabled()
    expect(screen.getByText('paused')).toBeInTheDocument()
    unmount()
    serve({ ...running, mode: 'HALTED', seq: 1, ack: ack(1, 'KILL', 'HALTED', 300) })
    bar()
    expect(await screen.findByRole('button', { name: 'Resume' })).toBeEnabled()
    expect(screen.getByText('halted')).toBeInTheDocument()
  })

  it('shows the API\'s refusal when a request is already waiting', async () => {
    const user = userEvent.setup()
    serve(running, [], () => HttpResponse.json({ refused: 'PENDING', detail: 'request #1 (KILL) is still waiting for the runner; only a KILL may replace it' }, { status: 409 }))
    bar()
    await user.click(await screen.findByRole('button', { name: 'Pause entries' }))
    expect(await screen.findByText(/only a KILL may replace it/)).toBeInTheDocument()
  })
})

describe('the kill switch', () => {
  it('opens a dialog listing what the runner will close and cancel, with Cancel focused', async () => {
    const user = userEvent.setup()
    const sent = serve(running)
    bar()
    await user.click(await screen.findByRole('button', { name: /^Kill/ }))
    const dialog = screen.getByRole('dialog', { name: 'Kill switch' })
    await waitFor(() => expect(within(dialog).getByText(/close XAUUSD/)).toBeInTheDocument())
    expect(within(dialog).getByText(/trade 555 · ticket 555/)).toBeInTheDocument()
    expect(within(dialog).getByText(/cancel 0 pending orders/i)).toBeInTheDocument()
    expect(within(dialog).getByText(/send nothing until you press Resume/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    expect(sent).toEqual([])
  })

  it('acts only on Kill now, with the note', async () => {
    const user = userEvent.setup()
    const sent = serve(running)
    bar()
    await user.click(await screen.findByRole('button', { name: /^Kill/ }))
    await user.type(screen.getByRole('textbox', { name: /note/i }), 'news spike')
    await user.click(screen.getByRole('button', { name: 'Kill now' }))
    await waitFor(() => expect(sent).toEqual([{ action: 'KILL', note: 'news spike', header: '1' }]))
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(screen.getByRole('alert', { name: 'Control' })).toHaveTextContent(/kill requested/i))
  })

  it('sends nothing when cancelled or escaped', async () => {
    const user = userEvent.setup()
    const sent = serve(running)
    bar()
    await user.click(await screen.findByRole('button', { name: /^Kill/ }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: /^Kill/ }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(sent).toEqual([])
  })

  it('says when there is nothing at a broker', async () => {
    const user = userEvent.setup()
    serve(running)
    server.use(http.get('/api/hands/ledger', () => HttpResponse.json({ state: 'NO_DATA', as_of: null, source: 'data/live/te_mt5_ledger.json', age_s: null, data: null, error: 'none' })))
    bar()
    await user.click(await screen.findByRole('button', { name: /^Kill/ }))
    expect(await screen.findByText(/nothing at a broker/i)).toBeInTheDocument()
  })

  it('shows the runner\'s answer with each result', async () => {
    serve({ mode: 'HALTED', seq: 1, pending: null, request: request(1, 'KILL', 20),
            ack: ack(1, 'KILL', 'HALTED', 15, { closed: [{ trade_id: '555', ticket: '555', market: 'XAUUSD', error: null }] }) })
    bar()
    await waitFor(() => expect(screen.getByTestId('control-phase')).toHaveTextContent(/KILL done by the runner .*: closed 1, cancelled 0, failed 0/))
    expect(screen.getByRole('alert', { name: 'Control' })).toHaveTextContent(/KILL done by the runner/)
  })

  it('lists each failed close, retried by the runner', async () => {
    serve({ mode: 'HALTED', seq: 1, pending: null, request: request(1, 'KILL', 20),
            ack: ack(1, 'KILL', 'HALTED', 15, { failed: [{ trade_id: '555', ticket: '555', market: 'XAUUSD', error: 'market closed' }] }) })
    bar()
    const phase = await screen.findByTestId('control-phase')
    await waitFor(() => expect(phase).toHaveTextContent(/1 close failed · retried every 5 s/))
    expect(phase.closest('[title]')).toHaveAttribute('title', expect.stringMatching(/XAUUSD ticket 555: market closed/))
  })

  it('says plainly when the runner has not answered in 15 s', async () => {
    serve({ ...running, pending: request(1, 'KILL', 16), request: request(1, 'KILL', 16) })
    bar()
    await waitFor(() => expect(screen.getByTestId('control-phase')).toHaveTextContent(
      /No answer from the runner in 15 s\. It may not be running: the broker may still hold positions\./))
    expect(screen.getByRole('alert', { name: 'Control' })).toHaveTextContent(/no answer from the runner/i)
  })

  it('is accessible, with the dialog open', async () => {
    const user = userEvent.setup()
    serve(running)
    bar()
    await user.click(await screen.findByRole('button', { name: /^Kill/ }))
    await screen.findByText(/close XAUUSD/)
    await expectAccessible(document.body)
  })
})

describe('the halt banner', () => {
  it('stands on every screen while halted, with Resume', async () => {
    const user = userEvent.setup()
    const sent = serve({ mode: 'HALTED', seq: 1, pending: null, request: request(1, 'KILL', 90), ack: ack(1, 'KILL', 'HALTED', 85) })
    const Wrapper = withQuery()
    render(<Wrapper><HaltBanner /></Wrapper>)
    const banner = await screen.findByRole('region', { name: 'Halted' })
    expect(banner).toHaveTextContent(/Halted by you at Tue 09:03:35 NY/)
    expect(banner).toHaveTextContent(/nothing is sent · the machine keeps running on paper/)
    await user.click(within(banner).getByRole('button', { name: 'Resume' }))
    await waitFor(() => expect(sent).toEqual([{ action: 'RESUME', note: null, header: '1' }]))
  })

  it('is absent while running', async () => {
    serve(running)
    const Wrapper = withQuery()
    render(<Wrapper><HaltBanner /></Wrapper>)
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Halted' })).toBeNull())
  })
})

describe('the keys', () => {
  it('never press a control: typing on the page sends nothing', async () => {
    const user = userEvent.setup()
    const sent = serve(running)
    bar()
    await screen.findByRole('button', { name: 'Pause entries' })
    await user.keyboard('pkrPKR123456789 {Escape}')
    expect(sent).toEqual([])
  })
})
