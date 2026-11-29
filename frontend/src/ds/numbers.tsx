'use client'
/**
 * Numbers on screen (frontend-suite Requirement 17.4): the mono face with tabular figures, so columns line up.
 * Profit and loss are told apart by sign and weight, never by the side's colours (Requirement 17.2).
 */
import { DASH, formatAge, formatMoney, formatPrice, formatR } from '@/lib/format'
import { useNow } from '@/lib/useNow'
import { cn } from '@/lib/utils'

const NUM = 'font-num tabular-nums'

function Missing({ what }: { what: string }) {
  return (
    <span className={cn(NUM, 'text-ink-3')}>
      <span aria-hidden="true">{DASH}</span>
      <span className="sr-only">{what}</span>
    </span>
  )
}

/** An R multiple: +1.23R, −1.00R, 0.00R. */
export function R({ value, className }: { value: number | null | undefined; className?: string }) {
  if (value === null || value === undefined || !Number.isFinite(value)) return <Missing what="no result" />
  const text = formatR(value)
  const sign = text.startsWith('+') ? 'pos' : text.startsWith('0') ? 'zero' : 'neg'
  return (
    <span data-sign={sign} className={cn(NUM, sign === 'pos' ? 'font-semibold text-ink' : 'text-ink-2', className)}>
      {text}
    </span>
  )
}

/** A price at its instrument's digits. */
export function Price({ value, digits, className }: { value: number | null | undefined; digits: number; className?: string }) {
  if (value === null || value === undefined) return <Missing what="no price" />
  return <span className={cn(NUM, className)}>{formatPrice(value, digits)}</span>
}

/** Money in its currency. */
export function Money({ value, currency = 'USD', className }: { value: number | null | undefined; currency?: string; className?: string }) {
  if (value === null || value === undefined) return <Missing what="no amount" />
  return <span className={cn(NUM, className)}>{formatMoney(value, currency)}</span>
}

/** How long ago `asOf` was: from `now`, else live, ticking each second. */
export function Age({ asOf, now, className }: { asOf: string | null | undefined; now?: Date; className?: string }) {
  const live = useNow(1000, now === undefined && Boolean(asOf))
  const ref = now ?? live
  if (!asOf || !ref) return <Missing what={asOf ? 'counting' : 'unknown'} />
  const seconds = (ref.getTime() - new Date(asOf).getTime()) / 1000
  return (
    <time dateTime={asOf} suppressHydrationWarning className={cn(NUM, className)}>
      {formatAge(seconds)}
    </time>
  )
}
