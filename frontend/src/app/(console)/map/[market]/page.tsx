import { Suspense } from 'react'

import { MapScreen } from '@/features/map/MapScreen'

export default async function Page({ params }: { params: Promise<{ market: string }> }) {
  const { market } = await params
  // The close and the window are read from the URL's query: the screen renders on the client.
  return <Suspense><MapScreen market={decodeURIComponent(market).toUpperCase()} /></Suspense>
}
