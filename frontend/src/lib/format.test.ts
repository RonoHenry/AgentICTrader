/** How the Console writes numbers (frontend-suite Requirement 17.4). */
import { describe, expect, it } from 'vitest'

import { formatAge, formatMoney, formatPct, formatPrice, formatR } from './format'

describe('R', () => {
  it('is signed with two decimals and a true minus', () => {
    expect(formatR(1.234)).toBe('+1.23R')
    expect(formatR(-1)).toBe('−1.00R')
    expect(formatR(0)).toBe('0.00R')
    expect(formatR(-0.004)).toBe('0.00R')                 // rounds to zero: no sign
  })

  it('is a dash when there is no result', () => {
    expect(formatR(null)).toBe('—')
    expect(formatR(undefined)).toBe('—')
    expect(formatR(Number.NaN)).toBe('—')
  })
})

describe('prices and money', () => {
  it('a price shows at the instrument\'s digits, without grouping, as on the chart', () => {
    expect(formatPrice(2712.4, 2)).toBe('2712.40')
    expect(formatPrice(1.04123, 5)).toBe('1.04123')
    expect(formatPrice(-0.5, 1)).toBe('−0.5')
    expect(formatPrice(null, 2)).toBe('—')
  })

  it('money is grouped, in its currency, with a true minus', () => {
    expect(formatMoney(10041.2)).toBe('$10,041.20')
    expect(formatMoney(-100)).toBe('−$100.00')
    expect(formatMoney(null)).toBe('—')
  })

  it('a share is a percentage', () => {
    expect(formatPct(0.54)).toBe('54%')
    expect(formatPct(0.575, 1)).toBe('57.5%')
    expect(formatPct(null)).toBe('—')
  })
})

describe('an age', () => {
  it('reads in the largest unit that fits', () => {
    expect(formatAge(23)).toBe('23 s')
    expect(formatAge(59.9)).toBe('59 s')
    expect(formatAge(61)).toBe('1 min')
    expect(formatAge(3600)).toBe('1 h')
    expect(formatAge(3720)).toBe('1 h 2 min')
    expect(formatAge(18 * 86400 + 5)).toBe('18 d')
  })

  it('is never negative (a clock a little ahead) and a dash when unknown', () => {
    expect(formatAge(-3)).toBe('0 s')
    expect(formatAge(null)).toBe('—')
  })
})
