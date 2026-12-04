'use client'
/**
 * The Console's shell (frontend-suite Requirement 1): the top bar, the rail and one working area, around every screen.
 * It owns the query client and the live stream, so every screen's queries refetch when their files change.
 *
 * `queryClient`, `connect`, `navigate`, `pathname` and `now` let a test drive it; the app passes none of them.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { usePathname, useRouter } from 'next/navigation'
import { Fragment, type ReactNode, useCallback, useEffect, useState } from 'react'

import { useMeta, useStatus } from '@/api/queries'
import { type Source, StreamProvider } from '@/api/stream'
import { HaltBanner } from '@/features/control/HaltBanner'
import { applyDensity, DENSITY_KEY, readDensity } from '@/lib/density'
import { onPref, readPref } from '@/lib/prefs'
import { setDisplayZone, ZONE_IDS, ZONE_KEY, type ZoneId } from '@/lib/time'

import { KeysHelp, useKeys } from './keys'
import { type Badges, Rail } from './Rail'
import { marketIn } from './screens'
import { TopBar } from './TopBar'

type Props = {
  children: ReactNode
  queryClient?: QueryClient
  connect?: (url: string) => Source
  navigate?: (href: string) => void
  pathname?: string
  now?: Date
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } } })
}

export function ConsoleShell({ children, queryClient, connect, ...frame }: Props) {
  const [client] = useState(() => queryClient ?? newQueryClient())
  return (
    <QueryClientProvider client={client}>
      <StreamProvider connect={connect}>
        <Frame {...frame}>{children}</Frame>
      </StreamProvider>
    </QueryClientProvider>
  )
}

function Frame({ children, navigate, pathname: given, now }: Omit<Props, 'queryClient' | 'connect'>) {
  const router = useRouter()
  const current = usePathname()
  const pathname = given ?? current ?? '/'
  const meta = useMeta()
  const status = useStatus()
  const market = marketIn(pathname) ?? meta.data?.data?.markets[0] ?? 'XAUUSD'
  const [help, setHelp] = useState(false)
  const go = useCallback((href: string) => (navigate ? navigate(href) : router.push(href)), [navigate, router])
  const toggleHelp = useCallback(() => setHelp((open) => !open), [])
  useKeys({ market, navigate: go, onHelp: toggleHelp })

  // The display zone (Requirement 16.2): New York until mounted, as the server renders; then the saved one. A change
  // renders every screen again, so each time on them reads the new zone.
  const [zone, setZone] = useState<ZoneId>('ny')
  useEffect(() => {
    const read = () => { const saved = readPref(ZONE_KEY, ZONE_IDS, 'ny'); setDisplayZone(saved); setZone(saved) }
    read()
    return onPref(ZONE_KEY, read)
  }, [])

  // Ready: hydrated and answering input. The hardening pass times a screen to this mark (Requirement 19.1).
  useEffect(() => { performance.mark('console-ready') }, [])

  // The density: set before the first paint by DENSITY_BOOT, and again once hydrated (hydrating <html> drops what the
  // boot script set, as the top bar re-applies the theme); then it follows a change made in another tab.
  useEffect(() => {
    const apply = () => applyDensity(readDensity())
    apply()
    return onPref(DENSITY_KEY, apply)
  }, [])

  // What needs attention, per screen (Requirement 1.3). Each screen adds its own as it is built.
  const envelope = status.data
  const badges: Badges = { command: status.isError || envelope?.state === 'STALE' || envelope?.state === 'UNREADABLE' ? 1 : 0 }

  return (
    <div className="grid h-screen grid-cols-[76px_1fr] grid-rows-[auto_auto_1fr] bg-ground text-ink">
      <a href="#main"
        className="sr-only z-50 rounded-ctl bg-panel-2 px-3 py-2 text-ink focus:not-sr-only focus:absolute focus:left-2 focus:top-2">
        Skip to the screen
      </a>
      <Fragment key={zone}>
        <TopBar now={now} onHelp={() => setHelp(true)} />
        <div className="col-span-2"><HaltBanner /></div>
        <Rail pathname={pathname} market={market} badges={badges} noculusUrl={meta.data?.data?.noculus_url} />
        <main id="main" tabIndex={-1} className="min-w-0 overflow-auto p-4 outline-none">{children}</main>
      </Fragment>
      <KeysHelp open={help} onClose={() => setHelp(false)} />
    </div>
  )
}
