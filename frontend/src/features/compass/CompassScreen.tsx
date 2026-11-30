'use client'
/** The Compass on the router: the week is the URL's query, replaced in place as it changes (Requirement 1.5). */
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useCallback } from 'react'

import { Compass } from './Compass'

export function CompassScreen() {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname() ?? '/compass'
  const onSearch = useCallback((next: string) => router.replace(`${pathname}${next ? `?${next}` : ''}`, { scroll: false }),
    [router, pathname])
  return <Compass search={params?.toString() ?? ''} onSearch={onSearch} />
}
