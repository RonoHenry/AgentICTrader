/** NY time, the trader's clock (frontend-suite FE-D10, Requirement 16.2). */
import { describe, expect, it } from 'vitest'

import { formatNy } from './time'

describe('NY time', () => {
  it('shows a UTC time in New York, with the weekday', () => {
    expect(formatNy('2026-12-01T14:02:11Z')).toBe('Tue 09:02:11')          // EST, UTC-5
    expect(formatNy('2026-07-01T14:00:00Z')).toBe('Wed 10:00:00')          // EDT, UTC-4
  })

  it('can leave out the seconds', () => {
    expect(formatNy('2026-12-01T14:02:11Z', { seconds: false })).toBe('Tue 09:02')
  })

  it('is a dash when there is no time', () => {
    expect(formatNy(null)).toBe('—')
    expect(formatNy('not a time')).toBe('—')
  })
})
