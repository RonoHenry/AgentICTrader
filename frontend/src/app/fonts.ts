/**
 * The Console's faces, self-hosted (frontend-suite Requirement 17.3): Inter for the interface, JetBrains Mono for
 * every number, Newsreader for the agent's voice. The files come from the pinned @fontsource-variable packages
 * (SIL Open Font License 1.1), so a build needs no network and never calls Google: next/font/google fetched every
 * weight at build time, and on this connection a build waited more than ten minutes for it.
 *
 * next/font wants each value written out as a literal, hence the repeated paths.
 */
import localFont from 'next/font/local'

export const inter = localFont({
  src: '../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  weight: '100 900',
  variable: '--font-inter',
  display: 'swap',
})

export const mono = localFont({
  src: '../../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
  weight: '100 800',
  variable: '--font-mono',
  display: 'swap',
})

export const voice = localFont({
  src: [
    { path: '../../node_modules/@fontsource-variable/newsreader/files/newsreader-latin-wght-normal.woff2', style: 'normal' },
    { path: '../../node_modules/@fontsource-variable/newsreader/files/newsreader-latin-wght-italic.woff2', style: 'italic' },
  ],
  weight: '200 800',
  variable: '--font-voice',
  display: 'swap',
})
