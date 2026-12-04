/** Numbers on screen (frontend-suite Requirement 17.4): in the mono face, signed R, prices at their digits. */
import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { expectAccessible } from '@/test/axe'

import { Age, Money, Price, R } from './numbers'
import { Provenance } from './Provenance'

afterEach(() => {
  vi.useRealTimers()
})

describe('R', () => {
  it.each([[1.234, '+1.23R', 'pos'], [-1, '−1.00R', 'neg'], [0, '0.00R', 'zero']] as const)(
    '%s reads %s', (value, text, sign) => {
      render(<R value={value} />)
      expect(screen.getByText(text)).toHaveAttribute('data-sign', sign)
    })

  it('says there is no result, not a blank', () => {
    render(<R value={null} />)
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(screen.getByText('no result')).toHaveClass('sr-only')
  })
})

describe('prices and money', () => {
  it('a price at its instrument\'s digits', () => {
    render(<Price value={2712.4} digits={2} />)
    expect(screen.getByText('2712.40')).toBeInTheDocument()
  })

  it('money in its currency', () => {
    render(<Money value={-100} />)
    expect(screen.getByText('−$100.00')).toBeInTheDocument()
  })
})

describe('an age', () => {
  it('from a fixed now', () => {
    render(<Age asOf="2026-12-01T14:02:11Z" now={new Date('2026-12-01T14:02:34Z')} />)
    expect(screen.getByText('23 s')).toHaveAttribute('datetime', '2026-12-01T14:02:11Z')
  })

  it('ticks on its own', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-01T14:02:21Z'))
    render(<Age asOf="2026-12-01T14:02:11Z" />)
    expect(screen.getByText('10 s')).toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(screen.getByText('1 min')).toBeInTheDocument()
  })
})

describe('the provenance chip', () => {
  it('names the source and when it was written, in NY time, on hover or focus', () => {
    render(<Provenance source="data/live/te_bridge.json" asOf="2026-12-01T14:02:11Z" />)
    const chip = screen.getByRole('button', { name: /te_bridge\.json/ })
    expect(chip).toHaveAccessibleDescription(/written Tue 09:02:11 NY/)
  })

  it('wraps a long source inside its tip: a path has no spaces, and an unwrapped one widened the screen (task 495)', () => {
    const source = 'data/research/thesis_engine/live/XAUUSD.jsonl+data/live/te_bridge.json+data/live/te_mt5_ledger.json'
    render(<Provenance source={source} asOf="2026-12-01T14:02:11Z" />)
    expect(screen.getByText(source)).toHaveClass('break-all')
  })

  it('marks a stale source', () => {
    render(<Provenance source="x.json" asOf="2026-12-01T14:02:11Z" stale />)
    expect(screen.getByRole('button', { name: /x\.json/ })).toHaveAttribute('data-stale', 'true')
  })

  it('is accessible', async () => {
    const { container } = render(
      <div><R value={1.5} /><Price value={1.04} digits={5} /><Money value={10} /><Provenance source="x" asOf={null} /></div>)
    await expectAccessible(container)
  })
})
