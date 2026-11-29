/** A value against its limit, and an estimate against its null (frontend-suite Requirements 2.3, 2.4, 9.3). */
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { formatPct } from '@/lib/format'
import { expectAccessible } from '@/test/axe'

import { CIBar, relation } from './CIBar'
import { Meter, meterLevel } from './Meter'

const pct = (v: number) => `${v.toFixed(1)}%`

describe('the meter', () => {
  it('is a meter named by its label, with the value against the limit', () => {
    render(<Meter label="Daily drawdown" value={0.6} limit={3} format={pct} />)
    const meter = screen.getByRole('meter', { name: 'Daily drawdown' })
    expect(meter).toHaveAttribute('aria-valuenow', '0.6')
    expect(meter).toHaveAttribute('aria-valuemax', '3')
    expect(meter).toHaveAttribute('aria-valuetext', '0.6% of 3.0%')
  })

  it.each([[0.2, 'low'], [1.6, 'mid'], [2.6, 'high'], [3, 'at_limit'], [3.4, 'at_limit']] as const)(
    '%s of 3 is %s', (value, level) => {
      expect(meterLevel(value, 3)).toBe(level)
      const { container } = render(<Meter label="x" value={value} limit={3} format={pct} />)
      expect(container.querySelector('[data-level]')).toHaveAttribute('data-level', level)
    })

  it('is accessible', async () => {
    const { container } = render(<Meter label="Open trades" value={1} limit={3} format={String} />)
    await expectAccessible(container)
  })
})

describe('the interval against its null', () => {
  const coin = { label: 'coin', at: 0.5 }
  const breakEven = { label: 'break-even', band: [0.57, 0.6] as [number, number] }

  it('relates an interval to a point or a band', () => {
    expect(relation(0.35, 0.72, coin)).toBe('spans')
    expect(relation(0.35, 0.55, breakEven)).toBe('below')
    expect(relation(0.61, 0.7, breakEven)).toBe('above')
    expect(relation(0.51, 0.7, coin)).toBe('above')
  })

  it('shows the estimate, its interval and n, and each null in words', () => {
    render(<CIBar label="Your weekly calls" estimate={0.54} low={0.35} high={0.72} n={28} minN={20}
                  nulls={[coin, breakEven]} domain={[0, 1]} format={formatPct} />)
    expect(screen.getByText('54% (35–72%, n=28)')).toBeInTheDocument()
    expect(screen.getByText(/no better than coin 50%/)).toBeInTheDocument()
    expect(screen.getByText(/no better than break-even 57–60%/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Your weekly calls: 54%, 95% interval 35–72%, n=28/ })).toBeInTheDocument()
  })

  it('says below and above when the interval clears a null', () => {
    render(<CIBar label="x" estimate={0.3} low={0.2} high={0.4} n={40} minN={20} nulls={[coin]} domain={[0, 1]}
                  format={formatPct} />)
    expect(screen.getByText(/below coin 50%/)).toBeInTheDocument()
  })

  it('shows no number while n is too small', () => {
    render(<CIBar label="Blind calls" estimate={0.7} low={0.4} high={0.9} n={12} minN={20} nulls={[coin]}
                  domain={[0, 1]} format={formatPct} />)
    expect(screen.getByText('n too small (12 of 20)')).toBeInTheDocument()
    expect(screen.queryByText(/70%/)).toBeNull()
  })

  it('is accessible', async () => {
    const { container } = render(
      <div>
        <CIBar label="a" estimate={0.54} low={0.35} high={0.72} n={28} minN={20} nulls={[coin]} domain={[0, 1]}
               format={formatPct} />
        <CIBar label="b" estimate={0.5} low={0.1} high={0.9} n={3} minN={20} nulls={[coin]} domain={[0, 1]}
               format={formatPct} />
      </div>)
    await expectAccessible(container)
  })
})
