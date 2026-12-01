'use client'
/** The chart, loaded in the browser only: Lightweight Charts draws on a canvas the server doesn't have. */
import dynamic from 'next/dynamic'

export const LazyChartPane = dynamic(() => import('./ChartPane'), {
  ssr: false,
  loading: () => <div aria-hidden="true" className="h-[560px] w-full animate-pulse rounded-panel bg-panel-2" />,
})
