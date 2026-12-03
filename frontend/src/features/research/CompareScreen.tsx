'use client'
/** Two runs compared on the router: the runs are the URL's query (`?a=&b=`), so a link or a reload opens the same. */
import { useSearchParams } from 'next/navigation'

import { Compare } from './Compare'

export function CompareScreen() {
  const params = useSearchParams()
  return <Compare a={params?.get('a') ?? ''} b={params?.get('b') ?? ''} />
}
