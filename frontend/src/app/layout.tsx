import type { Metadata } from 'next'
import type { ReactNode } from 'react'

import '@/ds/tokens.css'
import './globals.css'

import { inter, mono, voice } from './fonts'

/**
 * The root of every page: the self-hosted faces (./fonts.ts, Requirement 17.3) and the tokens. The Console's shell is
 * its own layout (task 474); the retired dashboard keeps its sidebar in app/(legacy).
 */
export const metadata: Metadata = {
  title: 'AgentICTrader Console',
  description: 'The one system on one screen: the map, the compass, the hands, the memory and the scorecard.',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable} ${voice.variable}`}>
      <body className="min-h-screen bg-ground font-ui text-body text-ink antialiased">{children}</body>
    </html>
  )
}
