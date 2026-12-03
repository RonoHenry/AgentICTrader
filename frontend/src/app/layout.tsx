import type { Metadata } from 'next'
import type { ReactNode } from 'react'

import '@/ds/tokens.css'
import './globals.css'

import { THEME_BOOT } from '@/features/shell/theme'
import { DENSITY_BOOT } from '@/lib/density'

import { inter, mono, voice } from './fonts'

/**
 * The root of every page: the self-hosted faces (./fonts.ts, Requirement 17.3), the tokens, and the theme applied
 * before the first paint (THEME_BOOT, Requirement 16.1). The Console's shell is app/(console)/layout.tsx.
 */
export const metadata: Metadata = {
  title: 'AgentICTrader Console',
  description: 'The one system on one screen: the map, the compass, the hands, the memory and the scorecard.',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The boot script sets data-theme on <html> before React hydrates, hence suppressHydrationWarning.
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${mono.variable} ${voice.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT + DENSITY_BOOT }} />
      </head>
      <body className="min-h-screen bg-ground font-ui text-body text-ink antialiased">{children}</body>
    </html>
  )
}
