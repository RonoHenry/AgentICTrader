/** The layers switched on, as one: markers in time order (Lightweight Charts draws them so). */
import type { LayerId, LayerOutput } from './types'

export { backtestLayer } from './backtest'
export { brokerLayer } from './broker'
export { calendarLayer } from './calendar'
export { callsLayer } from './calls'
export { killzonesLayer } from './killzones'
export { machineLayer } from './machine'
export { mapLayer } from './map'
export { closedBars, place, snap } from './snap'
export { thesisLayer } from './thesis'
export * from './types'

export function combine(outputs: Partial<Record<LayerId, LayerOutput>>, enabled: Partial<Record<LayerId, boolean>>): LayerOutput {
  const on = (Object.keys(outputs) as LayerId[]).filter((id) => enabled[id]).map((id) => outputs[id]!)
  return {
    markers: on.flatMap((o) => o.markers).sort((a, b) => a.time - b.time),
    lines: on.flatMap((o) => o.lines),
    segments: on.flatMap((o) => o.segments),
    boxes: on.flatMap((o) => o.boxes),
  }
}
