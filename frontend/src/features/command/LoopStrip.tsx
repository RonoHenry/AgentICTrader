/**
 * The loop as one strip (frontend-suite Requirement 4.6): map → compass → hands → memory → learn, each with whether it
 * is real. A role that isn't running says so: the map is AlgoMindDIS, which failed its tests; memory and learning
 * aren't built.
 */
import type { RunnerStatus } from '@/api/client'
import { Tag, type Tone } from '@/ds/Tag'
import { cn } from '@/lib/utils'

export type RoleState = 'live' | 'unvalidated' | 'paused' | 'halted' | 'off' | 'not built'
export type Role = { id: 'map' | 'compass' | 'hands' | 'memory' | 'learn'; name: string; what: string; state: RoleState; note: string }

const TONE: Record<RoleState, Tone> = { live: 'agent', unvalidated: 'warn', paused: 'warn', halted: 'crit', off: 'muted', 'not built': 'muted' }

export function loopRoles(status: RunnerStatus | null | undefined): Role[] {
  const source = status?.source ?? null
  const dis = Boolean(source?.startsWith('FILE:') && /dis/i.test(source))
  const called = status ? status.markets.filter((m) => m.theses.length > 0).length : 0
  const compass: Pick<Role, 'what' | 'state' | 'note'> = !status
    ? { what: 'your calls', state: 'off', note: 'no runner' }
    : source === 'NONE' ? { what: 'none', state: 'off', note: 'no side: the runner stays flat' }
    : source?.startsWith('FILE:') ? { what: 'a file', state: 'unvalidated', note: `${called} of ${status.markets.length} markets with a thesis` }
    : { what: 'your calls', state: 'live', note: `${called} of ${status.markets.length} markets with a live call` }
  const mode = status?.control?.mode
  const toBroker = status && (status.broker === 'mt5' || status.markets.some((m) => m.broker_events !== null && m.broker_events !== undefined))
  return [
    { id: 'map', name: 'Map', what: 'AlgoMindDIS', state: 'unvalidated',
      note: dis ? 'feeds the runner (failed H-AE, H-AF)' : 'not feeding the runner (failed H-AE, H-AF)' },
    { id: 'compass', name: 'Compass', ...compass },
    { id: 'hands', name: 'Hands', what: `Thesis Engine ${status?.version?.toUpperCase() ?? 'V1'}`,
      state: !status ? 'off' : mode === 'HALTED' ? 'halted' : mode === 'PAUSED' ? 'paused' : 'live',
      note: !status ? 'no runner' : toBroker ? `MT5${status.login_tail ? ` ••${status.login_tail}` : ''}` : 'paper only' },
    { id: 'memory', name: 'Memory', what: 'AlgoRAG', state: 'not built', note: 'live-execution part 4' },
    { id: 'learn', name: 'Learn', what: 'the scorecard', state: 'not built', note: 'task 489' },
  ]
}

export function LoopStrip({ status }: { status: RunnerStatus | null | undefined }) {
  return (
    <ol aria-label="The loop" className="flex flex-wrap items-stretch gap-1.5">
      {loopRoles(status).map((role, i) => (
        <li key={role.id}
          className={cn('flex min-w-36 flex-1 flex-col gap-0.5 rounded-panel border border-line bg-panel px-3 py-2',
            i > 0 && 'relative before:absolute before:-left-1.5 before:top-1/2 before:-translate-y-1/2 before:text-ink-3 before:content-["›"]')}>
          <span className="flex items-center justify-between gap-2">
            <span className="text-title font-semibold text-ink">{role.name}</span>
            <Tag tone={TONE[role.state]}>{role.state}</Tag>
          </span>
          <span className="text-small text-ink-2">{role.what}</span>
          <span className="text-small text-ink-3">{role.note}</span>
        </li>
      ))}
    </ol>
  )
}
