/**
 * A tag (frontend-suite design.md "Primitives"): UNVALIDATED, DIVERGED, PENDING, SNAPSHOT, MARKET CLOSED, STALE.
 * Its text is always --ink on the tone's soft fill, with the tone on its border: the fill alone can't carry it,
 * and the text stays at 4.5:1 in every theme (tokens.test.ts).
 */
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

export type Tone = 'muted' | 'ink' | 'long' | 'short' | 'agent' | 'warn' | 'crit'

const TONES: Record<Tone, string> = {
  muted: 'border-line-2 bg-panel-2 text-ink-2',
  ink: 'border-edge bg-panel-2 text-ink',
  long: 'border-long bg-long-soft text-ink',
  short: 'border-short bg-short-soft text-ink',
  agent: 'border-agent bg-agent-soft text-ink',
  warn: 'border-warn bg-warn-soft text-ink',
  crit: 'border-crit bg-crit-soft text-ink',
}

export function Tag({ tone = 'muted', title, className, children }:
  { tone?: Tone; title?: string; className?: string; children: ReactNode }) {
  return (
    <span data-tone={tone} title={title}
      className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-ctl border px-1.5 py-px text-label font-semibold uppercase',
        TONES[tone], className)}>
      {children}
    </span>
  )
}
