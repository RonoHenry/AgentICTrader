import { Suspense } from 'react'

import { ChartsScreen } from '@/features/charts/ChartsScreen'

export default async function Page({ params }: { params: Promise<{ market: string }> }) {
  const { market } = await params
  // The timeframe and the deep link are read from the URL's query: the screen renders on the client.
  return <Suspense><ChartsScreen market={decodeURIComponent(market).toUpperCase()} /></Suspense>
}
