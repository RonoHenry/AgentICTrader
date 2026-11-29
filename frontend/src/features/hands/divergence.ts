/**
 * How a broker trade's DIVERGED flag explains itself (frontend-suite Requirement 9.4): each reason the API found, then
 * the known divergences of live-execution's design, which explain a small FILL.
 */
export const KNOWN_DIVERGENCES = 'Known divergences: break-even moves up to a minute after the partial; a market order '
  + 'fills at the tick live and at the next bar\'s open on paper; a lot\'s value off the account currency is converted '
  + 'at the current price live and at the entry on paper.'

export function divergedTitle(reasons: string[]): string {
  return `${reasons.join('\n')}\n\n${KNOWN_DIVERGENCES}`
}
