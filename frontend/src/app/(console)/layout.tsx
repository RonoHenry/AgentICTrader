import type { ReactNode } from 'react'

import { ConsoleShell } from '@/features/shell/ConsoleShell'

/** Every Console screen, inside the shell: the top bar, the rail and the live stream (frontend-suite Requirement 1). */
export default function ConsoleLayout({ children }: { children: ReactNode }) {
  return <ConsoleShell>{children}</ConsoleShell>
}
