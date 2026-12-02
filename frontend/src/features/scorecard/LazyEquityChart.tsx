'use client'
/** The equity chart, loaded in the browser only: Lightweight Charts draws on a canvas the server doesn't have. */
import dynamic from 'next/dynamic'

export const LazyEquityChart = dynamic(() => import('./EquityChart'), {
  ssr: false,
  loading: () => <div aria-hidden="true" className="h-[260px] w-full animate-pulse rounded-panel bg-panel-2" />,
})
