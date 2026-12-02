'use client'
/** The Map on the router: the market is the path, the close and the window its query (Requirement 1.5). */
import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback } from 'react'

import { MarketMap } from './Map'

export function MapScreen({ market }: { market: string }) {
  const params = useSearchParams()
  const router = useRouter()
  const search = params?.toString() ?? ''
  const onSearch = useCallback((next: string) => router.replace(`/map/${encodeURIComponent(market)}${next ? `?${next}` : ''}`,
    { scroll: false }), [router, market])
  const onMarket = useCallback((next: string) => {
    const keep = new URLSearchParams(search)
    keep.delete('at')                                         // a close is the market's own
    const query = keep.toString()
    router.push(`/map/${encodeURIComponent(next)}${query ? `?${query}` : ''}`)
  }, [router, search])
  return <MarketMap market={market} search={search} onSearch={onSearch} onMarket={onMarket} />
}
