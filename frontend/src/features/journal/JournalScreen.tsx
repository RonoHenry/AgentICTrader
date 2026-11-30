'use client'
/** The Journal on the router: its filters are the URL's query, replaced in place as they change (Requirement 1.5). */
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useCallback } from 'react'

import { Journal } from './Journal'

export function JournalScreen() {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname() ?? '/journal'
  const onSearch = useCallback((next: string) => router.replace(`${pathname}${next ? `?${next}` : ''}`, { scroll: false }),
    [router, pathname])
  return <Journal search={params?.toString() ?? ''} onSearch={onSearch} />
}
