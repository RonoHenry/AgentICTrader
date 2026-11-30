/**
 * Where the last control request stands (frontend-suite Requirements 10.5, 10.6), from the runner's files alone, so a
 * reload shows the same: waiting, no answer after 15 seconds, or the runner's acknowledgement (done, failed closes,
 * refused). An acknowledgement is news for two minutes; a failed close stays news until it clears.
 */
import type { Schemas } from '@/api/client'

type Request = Schemas['ControlRequest']
type Ack = Schemas['ControlAck']
type State = Schemas['ControlState']

export const NO_ANSWER_S = 15
export const RECENT_S = 120

export type Phase =
  | { kind: 'idle' }
  | { kind: 'pending'; request: Request }
  | { kind: 'no_answer'; request: Request }
  | { kind: 'done' | 'failed' | 'refused'; ack: Ack }

/** `now` null (the page not mounted yet) never claims the runner is silent. */
export function controlPhase(state: State, now: Date | null): Phase {
  if (state.pending) {
    const age = now ? (now.getTime() - Date.parse(state.pending.at)) / 1000 : null
    return age !== null && age > NO_ANSWER_S ? { kind: 'no_answer', request: state.pending } : { kind: 'pending', request: state.pending }
  }
  const ack = state.ack
  if (!ack) return { kind: 'idle' }
  if (ack.failed.length > 0) return { kind: 'failed', ack }
  const age = now ? (now.getTime() - Date.parse(ack.at)) / 1000 : 0
  if (age > RECENT_S) return { kind: 'idle' }
  return { kind: ack.error ? 'refused' : 'done', ack }
}
