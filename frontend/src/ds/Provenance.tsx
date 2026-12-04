'use client'
/**
 * Where a number comes from (frontend-suite Requirement 2.1): a chip naming the source and when it was written, in
 * NY time, with its age live. The detail shows on hover or focus, and is the chip's accessible description.
 */
import { Info } from 'lucide-react'
import { useId } from 'react'

import { formatTime, zoneLabel } from '@/lib/time'
import { cn } from '@/lib/utils'

import { Age } from './numbers'

export function Provenance({ source, asOf, stale = false }: { source: string; asOf?: string | null; stale?: boolean }) {
  const tip = useId()
  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        aria-label={`Source: ${source}`}
        aria-describedby={tip}
        data-stale={stale ? 'true' : 'false'}
        className={cn('inline-flex h-6 w-6 items-center justify-center rounded-ctl text-ink-3 hover:text-ink',
          stale && 'text-warn')}
      >
        <Info aria-hidden="true" size={14} />
      </button>
      <span
        role="tooltip"
        id={tip}
        className="invisible absolute right-0 top-7 z-30 w-max max-w-xs rounded-ctl border border-line-2 bg-panel-2 px-2
          py-1.5 text-small text-ink-2 shadow-overlay group-focus-within:visible group-hover:visible"
      >
        <span className="block break-all font-num text-ink">{source}</span>
        {asOf ? <>written {formatTime(asOf)} {zoneLabel()} · <Age asOf={asOf} /> ago</> : <>written: not known</>}
        {stale && <span className="block text-warn">older than its limit</span>}
      </span>
    </span>
  )
}
