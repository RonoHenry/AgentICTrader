import type { Config } from 'tailwindcss'

import { tailwindColours } from './src/ds/tokens'

/**
 * The Console's tokens as Tailwind names (frontend-suite Requirement 17.1): `bg-panel-2`, `text-ink-3`,
 * `border-edge`, `bg-long-soft`, `font-num`, `text-body`. Each is a CSS variable from src/ds/tokens.css, so a theme
 * switch is one attribute. Spacing is Tailwind's 4 px grid (1 = 4 px ... 8 = 32 px). The colours are the tokens and
 * nothing else: a stock class (`bg-slate-50`) generates no CSS, so no colour reaches a screen outside the themes.
 */
const config: Config = {
  content: [
    './src/app/**/*.{ts,tsx}',
    './src/ds/**/*.{ts,tsx}',
    './src/features/**/*.{ts,tsx}',
    './src/charts/**/*.{ts,tsx}',
  ],
  theme: {
    colors: { transparent: 'transparent', current: 'currentColor', ...tailwindColours() },
    extend: {
      // A bare `border` takes the hairline token (Tailwind's own default was the stock gray-200).
      borderColor: { DEFAULT: 'var(--line)' },
      fontFamily: {
        ui: ['var(--f-ui)'],
        num: ['var(--f-num)'],
        voice: ['var(--f-voice)'],
      },
      fontSize: {
        label: ['11px', { lineHeight: '1.45', letterSpacing: '0.04em' }],
        small: ['12px', { lineHeight: '1.45' }],
        body: ['13px', { lineHeight: '1.45' }],
        title: ['15px', { lineHeight: '1.35' }],
        heading: ['18px', { lineHeight: '1.3' }],
        figure: ['24px', { lineHeight: '1.2' }],
      },
      borderRadius: { ctl: '6px', panel: '8px' },
      boxShadow: { overlay: 'var(--shadow)' },
      transitionDuration: { state: '120ms' },
    },
  },
  plugins: [],
}

export default config
