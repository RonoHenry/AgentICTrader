'use client'
/**
 * The week's calls (frontend-suite Requirements 7.1-7.5, 7.7): one row per market with the price now, the side, the
 * draw and the protected level, the call the runner trades on, and the other sources' sides.
 *
 * A change shows, before it is saved:
 * - the rule it breaks;
 * - what saving it changes (with an open trade, what happens to that trade).
 * Only the Save button saves. No key does, and a refusal shows the API's reason.
 */
import { Fragment, type ReactNode, useState } from 'react'

import type { CallRow, CallSide, CallsWeek, OthersWeek, RunnerCall } from '@/api/client'
import { type CallDraft, useSaveCall } from '@/api/queries'
import { Price } from '@/ds/numbers'
import { SideTag } from '@/ds/SideTag'
import { Tag, type Tone } from '@/ds/Tag'
import { formatTime, zoneLabel } from '@/lib/time'
import { cn } from '@/lib/utils'

import { changeLines, type Draft, draftErrors, level } from './rules'

const SIDES: { side: CallSide; label: string; glyph: string }[] = [
  { side: 'BULLISH', label: 'Bullish', glyph: '▲' }, { side: 'BEARISH', label: 'Bearish', glyph: '▼' },
  { side: 'NONE', label: 'None', glyph: '—' },
]

const RUNNER: Record<RunnerCall['state'], { text: string; tone?: Tone }> = {
  IN_USE: { text: '✓ in the runner' },
  PENDING: { text: 'PENDING', tone: 'warn' },
  DIFFERS: { text: 'DIFFERS', tone: 'crit' },
  SCHEDULED: { text: 'from the open', tone: 'agent' },
  NONE: { text: 'none: FLAT' },
  NOT_CALL: { text: 'not on calls', tone: 'warn' },
  NO_RUNNER: { text: 'no runner' },
}

function fromCall(row: CallRow): Draft {
  const call = row.call
  return { side: call?.side ?? null, draw: call?.draw != null ? String(call.draw) : '',
           protected: call?.protected != null ? String(call.protected) : '' }
}

const same = (a: Draft, b: Draft) => a.side === b.side && a.draw.trim() === b.draw.trim() && a.protected.trim() === b.protected.trim()

function Runner({ runner }: { runner: RunnerCall }) {
  const look = RUNNER[runner.state]
  return (
    <span title={runner.detail} className="text-small">
      {look.tone ? <Tag tone={look.tone}>{look.text}</Tag> : <span className="text-ink-2">{look.text}</span>}
    </span>
  )
}

function Others({ row, others, reveal }: { row: CallRow; others?: OthersWeek | null; reveal: boolean }) {
  if (!reveal && !row.call) return <span className="text-small text-ink-3">hidden until yours is saved</span>
  const sides = others?.rows.find((r) => r.market === row.market)?.sides ?? []
  if (sides.length === 0) return <span className="text-ink-3" title="no other source has a side this week">—</span>
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-small">
      {sides.map((s) => (
        <span key={s.source} title={`${s.label}: ${s.note}`} className="inline-flex items-center gap-1">
          <span className="text-ink-3">{s.source}</span><SideTag side={s.side} unvalidated />
        </span>
      ))}
      <Tag tone="warn" title="none of these has passed a test">UNVALIDATED</Tag>
    </span>
  )
}

type Message = { kind: 'saved' | 'refused'; text: string }

/** What a saved call means for the runner, in one sentence. */
export function savedText(market: string, runner: RunnerCall): string {
  switch (runner.state) {
    case 'PENDING': return 'Saved. The runner takes it at its next cycle.'
    case 'SCHEDULED': return 'Saved. The runner takes it when the week opens.'
    case 'IN_USE': return 'Saved. The runner already trades it.'
    case 'NONE': return `Saved. The runner trades nothing on ${market} this week.`
    case 'NO_RUNNER': return 'Saved. No runner is running: it reads the calls when it starts.'
    default: return `Saved, but ${runner.detail}.`
  }
}

function without<T>(all: Record<string, T>, gone: string): Record<string, T> {
  return Object.fromEntries(Object.entries(all).filter(([k]) => k !== gone))
}

export function CallsTable({ week, digits, others, reveal, now }:
  { week: CallsWeek; digits: Record<string, number>; others?: OthersWeek | null; reveal: boolean; now: Date }) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [messages, setMessages] = useState<Record<string, Message>>({})
  const save = useSaveCall()
  const key = (market: string) => `${week.week}:${market}`

  const edit = (row: CallRow, change: Partial<Draft>) => {
    setDrafts((all) => {
      const next = { ...(all[key(row.market)] ?? fromCall(row)), ...change }
      if (change.side === 'NONE') { next.draw = ''; next.protected = '' }
      return { ...all, [key(row.market)]: next }
    })
    setMessages((all) => without(all, row.market))
  }

  const submit = (row: CallRow, draft: Draft) => {
    const call: CallDraft = { week: week.week, side: draft.side!, draw: level(draft.draw), protected: level(draft.protected),
                              note: row.call?.note ?? '' }
    save.mutate({ market: row.market, call }, {
      onSuccess: (saved) => {
        setDrafts((all) => without(all, key(row.market)))
        const runner = saved.data?.runner
        setMessages((all) => ({ ...all, [row.market]: { kind: 'saved', text: runner ? savedText(row.market, runner) : 'Saved.' } }))
      },
      onError: (error) => setMessages((all) => ({ ...all, [row.market]: { kind: 'refused', text: error.message } })),
    })
  }

  const head = 'border-b border-line px-2 py-1.5 text-left text-label font-semibold uppercase text-ink-3'
  const field = 'w-24 rounded-ctl border border-edge bg-panel-2 px-1.5 py-0.5 font-num text-small text-ink disabled:opacity-50'

  return (
    // Its own horizontal scroll: at 200% zoom the table is wider than the screen, which must not scroll (task 495).
    <div className="overflow-x-auto">
    <table className="w-full border-collapse text-body">
      <caption className="sr-only">Calls for the week</caption>
      <thead>
        <tr>
          {['Market', 'Price now', 'Side', 'Draw', 'Protected', 'In the runner', 'Others (after yours)'].map((h) => (
            <th key={h} scope="col" className={head}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {week.rows.map((row) => {
          const draft = drafts[key(row.market)] ?? fromCall(row)
          const dirty = !same(draft, fromCall(row))
          const errors = dirty ? draftErrors(draft, row.price) : []
          const message = messages[row.market]
          const d = digits[row.market] ?? 5
          let detail: ReactNode = null
          if (dirty || message) {
            const lines = dirty && errors.length === 0 && draft.side ? changeLines(row, draft.side, week, now) : []
            const problems = [...errors, ...(message?.kind === 'refused' ? [message.text] : [])]
            detail = (
              <tr aria-label={`Before saving ${row.market}`} className="border-b border-line bg-panel-2">
                <td colSpan={7} className="space-y-1.5 px-2 py-2">
                  {problems.length > 0 && (
                    <p role="alert" aria-label={row.market} className="text-small text-crit">{problems.join(' · ')}</p>
                  )}
                  {lines.map((line) => <p key={line} className="text-small text-ink">{line}</p>)}
                  {message?.kind === 'saved' && (
                    <p role="status" aria-label={row.market} className="text-small text-ink-2">{message.text}</p>
                  )}
                  {dirty && (
                    <button type="button" disabled={errors.length > 0 || save.isPending}
                      onClick={() => submit(row, draft)}
                      className="rounded-ctl border border-agent bg-agent-soft px-2.5 py-1 text-small font-semibold text-ink disabled:opacity-50">
                      Save {row.market}
                    </button>
                  )}
                </td>
              </tr>
            )
          }
          return (
            <Fragment key={row.market}>
              <tr className={cn('border-b border-line', dirty && 'bg-panel-2')}>
                <th scope="row" className="px-2 py-1.5 text-left font-num font-semibold text-ink">{row.market}</th>
                <td className="px-2 py-1.5">
                  {row.price != null
                    ? <span title={`${row.price_source ?? ''} at ${formatTime(row.price_at)} ${zoneLabel()}`}><Price value={row.price} digits={d} /></span>
                    : <span className="text-ink-3" title="no price: the terminal isn't running (or the API runs with --no-terminal)">—</span>}
                </td>
                <td className="px-2 py-1.5">
                  <fieldset className="flex gap-1">
                    <legend className="sr-only">{row.market} side</legend>
                    {SIDES.map(({ side, label, glyph }) => (
                      <label key={side} className={cn('inline-flex cursor-pointer items-center gap-1 rounded-ctl border px-1.5 py-0.5 text-small',
                        // the radio itself is hidden: its keyboard focus shows on the label
                        'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus',
                        draft.side === side ? 'border-agent bg-agent-soft text-ink' : 'border-line-2 text-ink-2')}>
                        <input type="radio" name={`side-${week.week}-${row.market}`} value={side} checked={draft.side === side}
                          onChange={() => edit(row, { side })} className="sr-only" />
                        <span aria-hidden="true">{glyph}</span>{label}
                      </label>
                    ))}
                  </fieldset>
                </td>
                <td className="px-2 py-1.5">
                  <input type="text" inputMode="decimal" aria-label={`${row.market} draw`} value={draft.draw}
                    disabled={draft.side === 'NONE'} onChange={(e) => edit(row, { draw: e.target.value })} className={field} />
                </td>
                <td className="px-2 py-1.5">
                  <input type="text" inputMode="decimal" aria-label={`${row.market} protected`} value={draft.protected}
                    disabled={draft.side === 'NONE'} onChange={(e) => edit(row, { protected: e.target.value })} className={field} />
                </td>
                <td className="px-2 py-1.5"><Runner runner={row.runner} /></td>
                <td className="px-2 py-1.5"><Others row={row} others={others} reveal={reveal} /></td>
              </tr>
              {detail}
            </Fragment>
          )
        })}
      </tbody>
    </table>
    </div>
  )
}
