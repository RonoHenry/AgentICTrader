import type { ReactNode } from 'react'

import { NavSidebar } from '@/components/NavSidebar'

/**
 * The retired dashboard's pages, under /legacy since task 474 gave / and /journal to the Console (/legacy/dashboard,
 * /legacy/setups/[id], /legacy/agent, /legacy/journal, /legacy/analytics), with their own sidebar and look. Task 481
 * removes them once the Console replaces them.
 */
export default function LegacyLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen bg-slate-50 font-sans text-base text-slate-900">
      <NavSidebar />
      <main className="flex-1 overflow-auto p-6">{children}</main>
    </div>
  )
}
