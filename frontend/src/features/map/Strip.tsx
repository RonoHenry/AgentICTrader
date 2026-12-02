'use client'
/**
 * The strip (frontend-suite Requirement 8.2): one bar per D1 close, coloured by AlgoMindDIS's state and as tall as
 * its leading score, named in words for a screen reader. One tab stop: the arrow keys, Home and End move the close.
 */
import { type KeyboardEvent, useRef } from 'react'

import type { DisRow, DisTransition } from '@/api/client'
import { closeDate } from '@/lib/days'
import { cn } from '@/lib/utils'


export const STATE_FILL: Record<string, string> = {
  BULLISH: 'bg-long', BEARISH: 'bg-short', TRANSITIONAL: 'bg-warn', NEUTRAL: 'bg-ink-3', UNDETERMINED: 'bg-line-2',
}

export function rowLabel(r: DisRow): string {
  const side = r.side && r.side !== r.state ? ` (${r.side.toLowerCase()} side)` : ''
  return `${closeDate(r.close)}: ${r.state}${side}, bullish ${r.bullish.toFixed(2)}, bearish ${r.bearish.toFixed(2)}`
}

type Props = { rows: DisRow[]; selected: number | null; onPick: (row: DisRow) => void }

export function Strip({ rows, selected, onPick }: Props) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const shown = rows.findIndex((r) => r.close === selected)
  const stop = shown >= 0 ? shown : rows.length - 1
  const move = (i: number) => {
    const row = rows[i]
    if (!row) return
    onPick(row)
    buttons.current[i]?.focus()
  }
  const keys = (i: number) => (e: KeyboardEvent) => {
    const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: rows.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    move(to)
  }
  if (!rows.length) return <p className="text-ink-2">No D1 close in this window.</p>
  return (
    <div className="space-y-1">
      <div role="group" aria-label="D1 closes" className="flex h-20 items-end gap-px border-b border-line">
        {rows.map((r, i) => {
          const lead = Math.max(r.bullish, r.bearish)
          return (
            <button key={r.close} ref={(el) => { buttons.current[i] = el }} type="button" tabIndex={i === stop ? 0 : -1}
              aria-pressed={i === shown} aria-label={rowLabel(r)} title={rowLabel(r)} data-state={r.state}
              onClick={() => onPick(r)} onKeyDown={keys(i)}
              style={{ height: `${Math.round(20 + Math.min(1, lead) * 80)}%` }}
              className={cn('min-w-[3px] flex-1 rounded-t-sm opacity-80 transition-opacity duration-state hover:opacity-100',
                STATE_FILL[r.state] ?? 'bg-line-2', i === shown && 'opacity-100 outline outline-2 outline-offset-1 outline-ink')} />
          )
        })}
      </div>
      <div className="flex justify-between font-num text-label text-ink-3" aria-hidden="true">
        <span>{closeDate(rows[0].close)}</span>
        <span>{closeDate(rows[rows.length - 1].close)}</span>
      </div>
      <ul className="flex flex-wrap gap-x-3 text-label text-ink-2" aria-label="States">
        {Object.entries(STATE_FILL).map(([state, fill]) => (
          <li key={state} className="inline-flex items-center gap-1">
            <span aria-hidden="true" className={cn('inline-block h-2.5 w-2.5 rounded-sm', fill)} />{state.toLowerCase()}
          </li>
        ))}
        <li>height: the leading score</li>
      </ul>
    </div>
  )
}

export function Changes({ transitions, onPick }: { transitions: DisTransition[]; onPick: (close: string) => void }) {
  if (!transitions.length) return <p className="text-small text-ink-2">No change in this window.</p>
  return (
    <table aria-label="Changes" className="w-full border-collapse text-small">
      <thead>
        <tr>{['Close (NY)', 'Change', 'Trigger'].map((h) => (
          <th key={h} scope="col" className="border-b border-line px-2 py-1 text-left text-label uppercase text-ink-3">{h}</th>
        ))}</tr>
      </thead>
      <tbody>
        {transitions.map((t) => (
          <tr key={t.close} className="border-b border-line">
            <td className="px-2 py-1 font-num">
              <button type="button" className="text-ink underline decoration-line-2 underline-offset-2 hover:decoration-ink" onClick={() => onPick(t.close_at)}>
                {closeDate(t.close)}
              </button>
            </td>
            <td className="px-2 py-1 font-num text-ink">{t.previous} → {t.new}</td>
            <td className="px-2 py-1 text-ink-2">{t.trigger}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
