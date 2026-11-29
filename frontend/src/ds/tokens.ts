/**
 * The design tokens' names and roles (frontend-suite Requirement 17.1, design.md "The design system"). Their values
 * live once, in tokens.css, for each theme; Tailwind maps these names to the CSS variables (tailwind.config.ts), and
 * tokens.test.ts checks every theme defines them all and that their contrast holds.
 */
export const THEMES = ['dark', 'light', 'solarized'] as const
export type Theme = (typeof THEMES)[number]

/** The surfaces text and controls sit on: the page, a panel, a raised part, a selected row. */
export const SURFACES = ['ground', 'panel', 'panel-2', 'panel-3'] as const
/** Text: 4.5:1 on every surface (WCAG 1.4.3). */
export const TEXT = ['ink', 'ink-2', 'ink-3', 'long', 'short', 'agent', 'warn', 'crit'] as const
/** Interface parts that carry meaning (control borders, the focus ring, accents): 3:1 on every surface (WCAG 1.4.11). */
export const INTERFACE = ['edge', 'focus', 'long', 'short', 'agent', 'warn', 'crit'] as const
/** Each accent's soft fill, behind a tag's --ink text. */
export const SOFT = ['long-soft', 'short-soft', 'agent-soft', 'warn-soft', 'crit-soft'] as const
/** Dividers only: decorative, so no contrast rule applies (a control's border is --edge). */
export const LINES = ['line', 'line-2'] as const
/** The chart's candles (body and border/wick), its killzone band and its grid. */
export const CHART = ['c-up', 'c-up-b', 'c-dn', 'c-dn-b', 'kz', 'grid'] as const
export const OTHER = ['scrim', 'shadow'] as const

export const COLOUR_TOKENS = [...SURFACES, ...LINES, 'edge', 'focus', 'ink', 'ink-2', 'ink-3', 'long', 'short',
  'agent', 'warn', 'crit', ...SOFT, ...CHART, 'scrim'] as const
export const ALL_TOKENS = [...new Set([...COLOUR_TOKENS, ...OTHER])]

/** Tailwind's colour names for the tokens: `bg-panel-2`, `text-ink-3`, `border-edge`, `bg-long-soft`. */
export function tailwindColours(): Record<string, string> {
  return Object.fromEntries(COLOUR_TOKENS.map((name) => [name, `var(--${name})`]))
}
