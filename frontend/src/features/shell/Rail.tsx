'use client'
/**
 * The rail (frontend-suite Requirements 1.1, 1.3): each screen's icon and name, its key, the one open marked, and a
 * count where something needs attention: a REFUSED or MISSED decision, a STALE answer, a call missing for the week.
 * Below the screens, Noculus (Requirement 14.1): the blind tool, opened in its own tab, never inside the Console.
 */
import { EyeOff } from 'lucide-react'
import Link from 'next/link'

import { cn } from '@/lib/utils'

import { hrefFor, isOpen, SCREENS, type ScreenId } from './screens'

export type Badges = Partial<Record<ScreenId, number>>

type Props = { pathname: string; market: string; badges: Badges; noculusUrl?: string | null }

export function Rail({ pathname, market, badges, noculusUrl }: Props) {
  return (
    <nav aria-label="Screens" className="flex flex-col gap-0.5 overflow-y-auto border-r border-line bg-panel px-1.5 py-2">
      {SCREENS.map((screen) => {
        const open = isOpen(screen, pathname)
        const count = badges[screen.id] ?? 0
        const Icon = screen.icon
        return (
          <Link key={screen.id} href={hrefFor(screen, market)} aria-current={open ? 'page' : undefined}
            className={cn('group relative flex flex-col items-center gap-0.5 rounded-ctl px-1 py-1.5 text-ink-2 hover:bg-panel-2 hover:text-ink',
              open && 'bg-panel-3 text-ink')}>
            {open && <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-agent" />}
            <span className="relative">
              <Icon aria-hidden="true" size={18} strokeWidth={1.75} />
              {count > 0 && (
                <span aria-hidden="true"
                  className="absolute -right-2.5 -top-1.5 min-w-4 rounded-full bg-warn px-1 text-center font-num text-[10px] font-semibold leading-4 text-ground">
                  {count}
                </span>
              )}
            </span>
            <span className="text-label">{screen.label}</span>
            <span className="sr-only">
              , key {screen.key}{count > 0 ? `, ${count} ${count === 1 ? 'needs' : 'need'} attention` : ''}
            </span>
          </Link>
        )
      })}
      {noculusUrl && (
        <a href={noculusUrl} target="_blank" rel="noopener noreferrer" aria-label="Noculus, blind practice, opens in a new tab"
          className="mt-2 flex flex-col items-center gap-0.5 rounded-ctl border-t border-line px-1 pb-1.5 pt-2.5 text-ink-2 hover:bg-panel-2 hover:text-ink">
          <EyeOff aria-hidden="true" size={18} strokeWidth={1.75} />
          <span className="text-label">Noculus</span>
        </a>
      )}
    </nav>
  )
}
