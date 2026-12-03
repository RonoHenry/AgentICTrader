/** NY time, the trader's clock (frontend-suite FE-D10, Requirement 16.2). */
import { afterEach, describe, expect, it } from 'vitest'

import {
  displayZone, engineWindow, formatNy, formatTime, formatTradingDate, setDisplayZone, tradingDate, ZONE_IDS, zoneLabel,
} from './time'

describe('the trading date', () => {
  it('is the date of the day that closes at 17:00 New York (18:00 for the indices)', () => {
    expect(tradingDate(new Date('2026-12-01T14:02:11Z'))).toBe('2026-12-01')            // Tue 09:02 NY
    expect(tradingDate(new Date('2026-12-01T22:30:00Z'))).toBe('2026-12-02')            // Tue 17:30 NY: Wednesday's
    expect(tradingDate(new Date('2026-12-01T22:30:00Z'), 18)).toBe('2026-12-01')        // an index: still Tuesday
    expect(tradingDate(new Date('2026-12-01T23:30:00Z'), 18)).toBe('2026-12-02')
    expect(tradingDate(new Date('2026-07-01T21:30:00Z'))).toBe('2026-07-02')            // EDT: 17:30 NY
  })

  it('reads as a day, with the year when asked, the same way', () => {
    expect(formatTradingDate('2026-12-02')).toBe('Wed 2 Dec')
    expect(formatTradingDate('2026-10-16', { year: true })).toBe('Fri 16 Oct 2026')
  })
})

describe('the engine\'s window', () => {
  const v1: [number, number] = [0, 12]
  it('is open inside its New York hours on a weekday, and says when it closes', () => {
    expect(engineWindow(new Date('2026-12-01T14:02:11Z'), v1)).toEqual({ open: true, next: 'closes 12:00' })
  })

  it('says when it opens next when it is shut', () => {
    expect(engineWindow(new Date('2026-12-01T17:30:00Z'), v1)).toEqual({ open: false, next: 'opens Wed 00:00' })
    expect(engineWindow(new Date('2026-12-04T18:00:00Z'), v1)).toEqual({ open: false, next: 'opens Mon 00:00' })
    expect(engineWindow(new Date('2026-12-05T15:00:00Z'), v1)).toEqual({ open: false, next: 'opens Mon 00:00' })
    expect(engineWindow(new Date('2026-12-01T06:30:00Z'), [2, 4])).toEqual({ open: false, next: 'opens 02:00' })
  })
})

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

describe('the display zone (Requirement 16.2)', () => {
  afterEach(() => setDisplayZone('ny'))
  const at = '2026-12-02T23:30:00Z'                                             // 18:30 New York, Wednesday

  it("shows event times in New York by default, or in UTC, Nairobi or this browser's zone, each labelled", () => {
    expect([formatTime(at), zoneLabel()]).toEqual(['Wed 18:30:00', 'NY'])
    setDisplayZone('utc')
    expect([formatTime(at), zoneLabel()]).toEqual(['Wed 23:30:00', 'UTC'])
    setDisplayZone('nairobi')
    expect([formatTime(at, { seconds: false }), zoneLabel()]).toEqual(['Thu 02:30', 'EAT'])
    setDisplayZone('browser')
    expect(displayZone().iana).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
    expect(formatTime(null)).toBe('—')
  })

  it('keeps the trading date, and New York times, in New York whatever the zone', () => {
    for (const zone of ZONE_IDS) {
      setDisplayZone(zone)
      expect(tradingDate(new Date(at))).toBe('2026-12-03')                    // after 17:00 New York: Thursday's day
      expect(formatNy(at)).toBe('Wed 18:30:00')
    }
  })
})
