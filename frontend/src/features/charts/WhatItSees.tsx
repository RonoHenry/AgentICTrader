'use client'
/**
 * What the machine sees on this market (frontend-suite Requirement 6.6), at the crosshair's bar (by that bar's close)
 * or now: its state and last reason, the thesis it holds, the level it waits at, and the marks on the bar.
 */
import type { MachineRecords } from '@/api/client'
import type { Marker } from '@/charts/layers/types'
import { machineAt, marksAt } from '@/charts/see'
import { formatWall } from '@/charts/wall'
import { Price } from '@/ds/numbers'
import { Panel } from '@/ds/Panel'
import { SideTag } from '@/ds/SideTag'
import { StateChip } from '@/ds/StateChip'

type Props = { records: MachineRecords | null; missing: string | null; markers: Marker[]; hover: number | null; span: number;
               now: number; end: number | null; digits: number }

/** Bars that end more than two bars before now are a chart of the past: "now" is then the chart's end. */
export function WhatItSees({ records, missing, markers, hover, span, now, end, digits }: Props) {
  const past = end !== null && now - end > 2 * span
  const t = hover !== null ? hover + span - 1 : past ? end! - 1 : now
  const when = hover !== null ? `at ${formatWall(hover)} NY` : past ? `at the chart's end (${formatWall(end!)} NY)` : 'now'
  const sees = records ? machineAt(records, t) : null
  const marks = marksAt(markers, hover)
  return (
    <Panel title="What it sees" aside={when}>
      {!sees ? (
        <p className="text-small text-ink-2">{missing ?? 'Reading the machine…'}</p>
      ) : (
        <div className="space-y-2 text-small">
          <p className="flex flex-wrap items-center gap-2">
            <StateChip state={sees.state} />
            {sees.since !== null && <span className="font-num text-ink-3">since {formatWall(sees.since)}</span>}
          </p>
          {sees.thesis ? (
            <p className="flex flex-wrap items-baseline gap-x-2 text-ink">
              <SideTag side={sees.thesis.side} />
              <span>draw <Price value={sees.thesis.draw} digits={digits} /></span>
              <span>protected <Price value={sees.thesis.protected} digits={digits} /></span>
            </p>
          ) : <p className="text-ink-3">{sees.state === 'FLAT' ? 'no thesis: FLAT' : 'its thesis has ended'}</p>}
          {sees.level && (
            <p className="text-ink-2">
              level {sees.level.tf} {sees.level.kind} <Price value={sees.level.low} digits={digits} />-<Price value={sees.level.high} digits={digits} />
            </p>
          )}
          {sees.reason && <p className="font-voice text-ink">&ldquo;{sees.reason}&rdquo;</p>}
          {marks.length > 0 && (
            <ul aria-label="Marks on this bar" className="space-y-0.5 border-t border-line pt-1.5 text-ink-2">
              {marks.map((m) => <li key={m.id}>{m.title}</li>)}
            </ul>
          )}
        </div>
      )}
    </Panel>
  )
}
