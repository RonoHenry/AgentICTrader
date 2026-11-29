/**
 * How the Console writes numbers (frontend-suite Requirement 17.4). Every number is shown in the mono face with
 * tabular figures by its component (ds/numbers.tsx); these give the text. A negative takes a true minus (U+2212),
 * and a missing value is a dash, never a blank or a zero.
 */
export const DASH = '—'
const MINUS = '−'

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** An R multiple: signed, two decimals. A result that rounds to zero has no sign. */
export function formatR(value: number | null | undefined): string {
  if (!finite(value)) return DASH
  const rounded = Math.round(value * 100) / 100
  if (rounded === 0) return '0.00R'
  return `${rounded > 0 ? '+' : MINUS}${Math.abs(rounded).toFixed(2)}R`
}

/** A price at its instrument's digits, ungrouped, as the chart and the terminal show it. */
export function formatPrice(value: number | null | undefined, digits: number): string {
  if (!finite(value)) return DASH
  return `${value < 0 ? MINUS : ''}${Math.abs(value).toFixed(digits)}`
}

/** Money in its currency, grouped. */
export function formatMoney(value: number | null | undefined, currency = 'USD'): string {
  if (!finite(value)) return DASH
  const text = new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(Math.abs(value))
  return value < 0 ? `${MINUS}${text}` : text
}

/** A share (0.54) as a percentage (54%). */
export function formatPct(value: number | null | undefined, decimals = 0): string {
  if (!finite(value)) return DASH
  return `${(value * 100).toFixed(decimals)}%`
}

/** An age in seconds, in the largest unit that fits: 23 s, 4 min, 1 h 2 min, 18 d. */
export function formatAge(seconds: number | null | undefined): string {
  if (!finite(seconds)) return DASH
  const s = Math.max(0, Math.floor(seconds))
  if (s < 60) return `${s} s`
  if (s < 3600) return `${Math.floor(s / 60)} min`
  if (s < 86400) {
    const minutes = Math.floor((s % 3600) / 60)
    return minutes ? `${Math.floor(s / 3600)} h ${minutes} min` : `${Math.floor(s / 3600)} h`
  }
  return `${Math.floor(s / 86400)} d`
}
