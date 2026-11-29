/**
 * What the bridge decided for an intent (live-execution Requirements 11-13): SENT, REFUSED with its code, MISSED,
 * CLOSED, or a failure. The code is always written out: REFUSED · IN_TRADE, never a colour to decode.
 */
import { Tag, type Tone } from './Tag'

const TONE: Record<string, Tone> = { SENT: 'agent', REFUSED: 'warn', MISSED: 'muted', CLOSED: 'ink', CLOSE_FAILED: 'crit' }

export function DecisionTag({ event, reason }: { event: string; reason?: string | null }) {
  return <Tag tone={TONE[event] ?? 'muted'}>{event}{reason ? ` · ${reason}` : ''}</Tag>
}
