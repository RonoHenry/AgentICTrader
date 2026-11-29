/**
 * The side (frontend-suite Requirement 17.2): long blue ▲, short orange ▼, none —. Never colour alone: the glyph and
 * the word are always there, and never green and red, so a side is never read as a profit or a loss. A side from an
 * unvalidated source (AlgoMindDIS, the language model) has a dashed outline and says so (Requirement 2.5).
 */
import { cn } from '@/lib/utils'

const SIDES: Record<string, { glyph: string; tone: 'long' | 'short' | 'none' }> = {
  BULLISH: { glyph: '▲', tone: 'long' }, LONG: { glyph: '▲', tone: 'long' },
  BEARISH: { glyph: '▼', tone: 'short' }, SHORT: { glyph: '▼', tone: 'short' },
  NONE: { glyph: '—', tone: 'none' },
}
const COLOUR = { long: 'text-long', short: 'text-short', none: 'text-ink-2' }

export function SideTag({ side, unvalidated = false, className }: { side: string; unvalidated?: boolean; className?: string }) {
  const known = SIDES[side.toUpperCase()] ?? { glyph: '·', tone: 'none' as const }
  return (
    <span
      data-side={known.tone}
      data-unvalidated={unvalidated ? 'true' : undefined}
      title={unvalidated ? 'from an unvalidated source' : undefined}
      className={cn('inline-flex items-center gap-1 whitespace-nowrap font-num font-semibold', COLOUR[known.tone],
        unvalidated && 'rounded-ctl px-1 outline-dashed outline-1 outline-offset-1', className)}
    >
      <span aria-hidden="true">{known.glyph}</span>
      {side}
      {unvalidated && <span className="sr-only">, unvalidated</span>}
    </span>
  )
}
