/**
 * What the Compass says before a save (frontend-suite Requirements 7.3, 7.4). The API checks the same rules and stays
 * the judge (`console_api.calls`); these let the trader see a broken rule, and what a save changes, before pressing.
 */
import type { CallRow, CallSide, CallsWeek } from '@/api/client'

import { formatNyDayTime } from './time'

export type Draft = { side: CallSide | null; draw: string; protected: string }

/** A level as typed: a number, null when empty, NaN when not a number. */
export function level(text: string): number | null {
  const t = text.trim()
  if (!t) return null
  const v = Number(t)
  return Number.isFinite(v) ? v : Number.NaN
}

/** A price as the API writes it in its reasons: 2684.3, 1.0498. */
export function plain(price: number): string {
  return String(Number(price.toFixed(6)))
}

/** The first rule the draft breaks, as the API would say it; [] when it keeps them all. */
export function draftErrors(draft: Draft, price: number | null | undefined): string[] {
  const { side } = draft
  if (!side) return ['pick a side']
  if (side === 'NONE') return draft.draw.trim() || draft.protected.trim() ? ['NONE has no draw or protected level'] : []
  const draw = level(draft.draw)
  const protectedLevel = level(draft.protected)
  if (draw === null || Number.isNaN(draw)) return [`a ${side} call needs its draw`]
  if (protectedLevel === null || Number.isNaN(protectedLevel)) return [`a ${side} call needs its protected level`]
  const bull = side === 'BULLISH'
  if (bull ? protectedLevel >= draw : protectedLevel <= draw) {
    return [`a ${side} call's protected level must be ${bull ? 'below' : 'above'} its draw`]
  }
  if (price === null || price === undefined || !Number.isFinite(price)) return []
  if (bull ? draw <= price : draw >= price) return [`a ${side} draw must be ${bull ? 'above' : 'below'} the price (${plain(price)})`]
  if (bull ? protectedLevel >= price : protectedLevel <= price) {
    return [`a ${side} call's protected level must be ${bull ? 'below' : 'above'} the price (${plain(price)})`]
  }
  return []
}

/**
 * What saving ``side`` for the row's market changes (Requirement 7.4). With a trade open on the market, what happens
 * to it: the runner replays with the latest call only, so the trade of the call it replaces leaves its journal. At the
 * broker it stays with its own stop and target, unmanaged; the bridge sends nothing new there until it closes
 * (checked on the runner, frontend-suite task 484).
 */
export function changeLines(row: CallRow, side: CallSide, week: CallsWeek, now: Date): string[] {
  const m = row.market
  const open = now.getTime() >= new Date(week.opens).getTime()
  const from = open ? 'from its next cycle' : `from the week's open (${formatNyDayTime(week.opens)} NY)`
  const lines = [side === 'NONE' ? `The runner will trade nothing on ${m} ${from}.`
                                 : `The runner will trade only ${side} on ${m} ${from}.`]
  const trade = row.open_trade
  if (trade?.broker_trade_id) {
    const what = [trade.direction, `ticket ${trade.broker_trade_id}`].filter(Boolean).join(', ')
    lines.push(`${m} has an open trade (${what}). Saving replaces the call the runner replays, so that trade leaves its `
      + 'journal: it stays open at the broker with its own stop and target, the machine no longer manages it (no time '
      + `exit), and nothing new goes to the broker on ${m} until it closes.`)
  } else if (trade?.paper) {
    lines.push(`${m} is in a paper trade. Saving replaces the call the runner replays, so that trade leaves its journal.`)
  }
  return lines
}
