'use client'
/** Charts on the router: the market is the path, the timeframe and the deep link its query (Requirement 1.5). */
import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback } from 'react'

import { Charts } from './Charts'

export function ChartsScreen({ market }: { market: string }) {
  const params = useSearchParams()
  const router = useRouter()
  const search = params?.toString() ?? ''
  const onSearch = useCallback((next: string) => router.replace(`/charts/${encodeURIComponent(market)}${next ? `?${next}` : ''}`,
    { scroll: false }), [router, market])
  const onMarket = useCallback((next: string) => {
    const keep = new URLSearchParams(search)
    for (const key of ['at', 'order', 'run', 'trade']) keep.delete(key)       // a time and a trade are the market's own
    const query = keep.toString()
    router.push(`/charts/${encodeURIComponent(next)}${query ? `?${query}` : ''}`)
  }, [router, search])
  return <Charts market={market} search={search} onSearch={onSearch} onMarket={onMarket} />
}
