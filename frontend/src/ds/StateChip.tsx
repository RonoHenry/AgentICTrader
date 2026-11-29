/**
 * The Thesis Engine's state on a market (frontend-suite design.md "Primitives"): FLAT → THESIS → AT_LEVEL → ARMED
 * → IN_TRADE → SPENT, in words, with five pips for how far the machine has come. The machine's own colour is the
 * agent's (magenta): its intensity grows with the stage. A state it doesn't know shows as it is, neutral.
 */
import { cn } from '@/lib/utils'

export const STAGES = ['FLAT', 'THESIS', 'AT_LEVEL', 'ARMED', 'IN_TRADE', 'SPENT'] as const

const LOOK: Record<string, string> = {
  FLAT: 'border-line-2 text-ink-3',
  THESIS: 'border-edge text-ink',
  AT_LEVEL: 'border-agent text-ink',
  ARMED: 'border-agent bg-agent-soft text-ink',
  IN_TRADE: 'border-agent bg-agent-soft text-ink font-semibold',
  SPENT: 'border-line-2 text-ink-2',
}

export function StateChip({ state, className }: { state: string; className?: string }) {
  const stage = STAGES.indexOf(state as (typeof STAGES)[number])
  return (
    <span data-state={state}
      className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-ctl border px-1.5 py-px text-label uppercase',
        LOOK[state] ?? 'border-line-2 text-ink-2', className)}>
      <span>{state.replace('_', ' ')}</span>
      {stage > 0 && (
        <>
          <span aria-hidden="true" className="inline-flex gap-0.5">
            {STAGES.slice(1).map((s, i) => (
              <span key={s} className={cn('h-1.5 w-1.5 rounded-full', i < stage ? 'bg-agent' : 'bg-line-2')} />
            ))}
          </span>
          <span className="sr-only">, stage {stage} of {STAGES.length - 1}</span>
        </>
      )}
    </span>
  )
}
