/** The calendar layer (frontend-suite Requirement 6.5): each high-impact release marked at its time. */
import type { CalendarEvent } from '@/api/client'

import { place } from './snap'
import type { ClosedBars, LayerOutput, Marker } from './types'

const num = (x: number | null | undefined) => (x === null || x === undefined ? '—' : String(x))

export function calendarLayer(events: CalendarEvent[], bars: ClosedBars): LayerOutput {
  const markers: Marker[] = []
  events.forEach((e, i) => {
    const time = place(e.at, bars)
    if (time === null) return
    markers.push({ id: `news-${i}-${e.at}`, layer: 'calendar', time, at: e.at, position: 'aboveBar', shape: 'square',
                   tone: 'warn', text: e.currency,
                   title: `${e.currency} ${e.event} (forecast ${num(e.forecast)}, previous ${num(e.previous)})` })
  })
  return { markers, lines: [], segments: [], boxes: [] }
}
