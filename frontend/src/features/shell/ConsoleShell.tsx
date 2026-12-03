'use client'
/**
 * The Console's shell (frontend-suite Requirement 1): the top bar, the rail and one working area, around every screen.
 * It owns the query client and the live stream, so every screen's queries refetch when their files change.
 *
 * `queryClient`, `connect`, `navigate`, `pathname` and `now` let a test drive it; the app passes none of them.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { usePathname, useRouter } from 'next/navigation'
import { type ReactNode, useCallback, useState } from 'react'

import { useMeta, useStatus } from '@/api/queries'
import { type Source, StreamProvider } from '@/api/stream'
import { HaltBanner } from '@/features/control/HaltBanner'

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

  // What needs attention, per screen (Requirement 1.3). Each screen adds its own as it is built.
  const envelope = status.data
  const badges: Badges = { command: status.isError || envelope?.state === 'STALE' || envelope?.state === 'UNREADABLE' ? 1 : 0 }

  return (
    <div className="grid h-screen grid-cols-[76px_1fr] grid-rows-[auto_auto_1fr] bg-ground text-ink">
      <a href="#main"
        className="sr-only z-50 rounded-ctl bg-panel-2 px-3 py-2 text-ink focus:not-sr-only focus:absolute focus:left-2 focus:top-2">
        Skip to the screen
      </a>
      <TopBar now={now} onHelp={() => setHelp(true)} />
      <div className="col-span-2"><HaltBanner /></div>
      <Rail pathname={pathname} market={market} badges={badges} noculusUrl={meta.data?.data?.noculus_url} />
      <main id="main" tabIndex={-1} className="min-w-0 overflow-auto p-4 outline-none">{children}</main>
      <KeysHelp open={help} onClose={() => setHelp(false)} />
    </div>
  )
}
