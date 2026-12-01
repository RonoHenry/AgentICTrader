/**
 * What the machine sees on a market at a moment (frontend-suite Requirement 6.6): its state and last reason, the
 * thesis it holds and the level it waits at, read from its records up to that moment (a wall second on the chart's
 * axis: the crosshair's, or now). Nothing after the moment is read.
 */
import type { MachineRecords } from '@/api/client'

import type { Marker } from './layers/types'
import { wallSeconds } from './wall'

type Records = Pick<MachineRecords, 'theses' | 'transitions' | 'levels'>
export type Sees = {
  state: string
  since: number | null              // when it moved there (wall second)
  reason: string | null
  thesis: Records['theses'][number] | null
  level: Records['levels'][number] | null
}

const WAITING = new Set(['AT_LEVEL', 'ARMED', 'IN_TRADE'])

export function machineAt(records: Records, t: number): Sees {
  let last: Records['transitions'][number] | null = null
  for (const move of records.transitions) {
    if (wallSeconds(move.at) <= t && (!last || wallSeconds(move.at) >= wallSeconds(last.at))) last = move
  }
  const thesis = records.theses
    .filter((th) => wallSeconds(th.since) <= t && t < wallSeconds(th.until))
    .sort((a, b) => wallSeconds(b.since) - wallSeconds(a.since))[0] ?? null
  const state = last?.to ?? 'FLAT'
  const level = last && WAITING.has(state)
    ? records.levels.filter((lv) => lv.id === last!.level_id && wallSeconds(lv.at) <= t).at(-1) ?? null
    : null
  return { state, since: last ? wallSeconds(last.at) : null, reason: last?.reason ?? null,
           thesis: state === 'FLAT' ? null : thesis, level }
}

/** The marks on the bar at `time`: what the crosshair shows, reasons included. */
export function marksAt(markers: Marker[], time: number | null): Marker[] {
  return time === null ? [] : markers.filter((m) => m.time === time)
}
