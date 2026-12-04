/** The panel renders every answer's state itself (frontend-suite Requirements 2.1, 3.1, 3.2). */
import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { expectAccessible } from '@/test/axe'

import { type Answer, Panel, panelView } from './Panel'

type Data = { n: number }
const envelope = (state: 'OK' | 'NO_DATA' | 'STALE' | 'UNREADABLE', extra = {}) => ({
  state, as_of: '2026-12-01T14:02:11Z', source: 'data/research/thesis_engine/live/status.json', age_s: 23,
  data: state === 'OK' || state === 'STALE' ? { n: 4 } : null, error: null, ...extra,
})
const answer = (state: 'OK' | 'NO_DATA' | 'STALE' | 'UNREADABLE', extra = {}): Answer<Data> =>
  ({ status: 'success', data: envelope(state, extra) })

const panel = (a?: Answer<Data>) => (
  <Panel<Data> title="Markets" answer={a}>{(data) => <p>{data.n} markets</p>}</Panel>
)
const region = () => screen.getByRole('region', { name: 'Markets' })

afterEach(() => {
  vi.useRealTimers()
})

describe('the panel', () => {
  it('shows the data when OK, with where it came from', () => {
    render(panel(answer('OK')))
    expect(region()).toHaveAttribute('data-state', 'OK')
    expect(screen.getByText('4 markets')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /status\.json/ })).toBeInTheDocument()
  })

  it('shows a skeleton while it waits, then OFFLINE after 10 seconds', () => {
    vi.useFakeTimers()
    render(panel({ status: 'pending' }))
    expect(region()).toHaveAttribute('data-state', 'LOADING')
    expect(region()).toHaveAttribute('aria-busy', 'true')
    act(() => { vi.advanceTimersByTime(9_999) })
    expect(region()).toHaveAttribute('data-state', 'LOADING')
    act(() => { vi.advanceTimersByTime(1) })
    expect(region()).toHaveAttribute('data-state', 'OFFLINE')
    expect(screen.getByText(/no answer in 10 s/i)).toBeInTheDocument()
  })

  it('is OFFLINE when the API refused or did not answer, and says what it said', () => {
    render(panel({ status: 'error', error: new Error('the Console API answered 403: HOST: not this machine') }))
    expect(region()).toHaveAttribute('data-state', 'OFFLINE')
    expect(screen.getByText(/the console api isn't answering/i)).toBeInTheDocument()
    expect(screen.getByText(/403: HOST/)).toBeInTheDocument()
  })

  it('says what is missing and how to produce it when there is NO_DATA', () => {
    render(panel(answer('NO_DATA', { as_of: null, error: 'no status yet: start python -m thesis_engine live' })))
    expect(region()).toHaveAttribute('data-state', 'NO_DATA')
    expect(screen.getByText(/python -m thesis_engine live/)).toBeInTheDocument()
    expect(screen.queryByText('4 markets')).toBeNull()
  })

  it('keeps STALE data on screen, dimmed, with its age', () => {
    render(panel(answer('STALE', { age_s: 1571853 })))
    expect(region()).toHaveAttribute('data-state', 'STALE')
    expect(screen.getByText('4 markets')).toBeInTheDocument()
    expect(screen.getByText(/stale: written 18 d ago/i)).toBeInTheDocument()
  })

  it('dims STALE data by its colour, never its contrast: the text still reads at 4.5:1 (task 495)', () => {
    render(panel(answer('STALE', { age_s: 1571853 })))
    const dimmed = screen.getByText('4 markets').closest('[data-dimmed]')
    expect(dimmed).not.toBeNull()
    expect(dimmed!.className).toMatch(/grayscale/)
    expect(dimmed!.className).not.toMatch(/opacity/)
  })

  it('keeps a STALE chart in its colours when asked, its age still said', () => {
    // A chart of recorded bars is STALE by nature: its candles keep their colours (task 486).
    render(<Panel<Data> title="Markets" answer={answer('STALE', { age_s: 1571853 })} dimStale={false}>
      {(data) => <p>{data.n} markets</p>}
    </Panel>)
    expect(screen.getByText(/stale: written 18 d ago/i)).toBeInTheDocument()
    expect(screen.getByText('4 markets').closest('[data-dimmed]')).toBeNull()
  })

  it('names the file and the error when it is UNREADABLE', () => {
    render(panel(answer('UNREADABLE', { error: 'markets.0.state: Field required' })))
    expect(region()).toHaveAttribute('data-state', 'UNREADABLE')
    expect(screen.getByText(/markets\.0\.state: Field required/)).toBeInTheDocument()
    expect(screen.getAllByText(/status\.json/).length).toBeGreaterThan(0)
  })

  it('is a plain frame without an answer', () => {
    render(<Panel title="Limits"><p>read only</p></Panel>)
    expect(screen.getByRole('region', { name: 'Limits' })).toHaveAttribute('data-state', 'OK')
    expect(screen.getByText('read only')).toBeInTheDocument()
  })

  it.each(['OK', 'NO_DATA', 'STALE', 'UNREADABLE'] as const)('is accessible when %s', async (state) => {
    const { container } = render(panel(answer(state)))
    await expectAccessible(container)
  })

  it('is accessible while loading and when offline', async () => {
    const { container, rerender } = render(panel({ status: 'pending' }))
    await expectAccessible(container)
    rerender(panel({ status: 'error', error: new Error('down') }))
    await expectAccessible(container)
  })
})

describe('the panel\'s state', () => {
  it('follows the answer', () => {
    expect(panelView(undefined, false)).toBe('OK')
    expect(panelView({ status: 'pending' }, false)).toBe('LOADING')
    expect(panelView({ status: 'pending' }, true)).toBe('OFFLINE')
    expect(panelView({ status: 'error' }, false)).toBe('OFFLINE')
    expect(panelView(answer('STALE'), false)).toBe('STALE')
  })
})
