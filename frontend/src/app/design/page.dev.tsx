/**
 * /design: the living style guide (frontend-suite Requirement 17.5). A `.dev.tsx` page: next.config.ts serves it under
 * `next dev` only, so no production build has the route or its samples.
 */
import type { Metadata } from 'next'

import { StyleGuide } from '@/features/design/StyleGuide'

export const metadata: Metadata = { title: 'Style guide · AgentICTrader Console' }

export default function DesignPage() {
  return <StyleGuide />
}
