'use client'
/**
 * Pause and the kill switch, in the top bar on every screen (frontend-suite Requirements 1.2, 10, 18.2).
 *
 * - Pause entries: one press. Resume: one press, from paused or halted.
 * - Kill: opens the dialog; only its "Kill now" sends.
 * - While a request waits for the runner, only Kill can be pressed (the API refuses the rest).
 * - The last request's phase: requested, then the runner's answer with what it did, or its silence after 15 s.
 *
 * Pause and resume are said politely; a kill, a failed close and a silent runner at once. No key presses a control.
 */
import { useState } from 'react'

import { ApiError } from '@/api/client'
import { type ControlAction, useControl, useSendControl } from '@/api/queries'
import { Tag } from '@/ds/Tag'
import { formatTime } from '@/lib/time'
import { useNow } from '@/lib/useNow'
import { cn } from '@/lib/utils'

import { KillDialog } from './KillDialog'
import { controlPhase, type Phase } from './phase'

const MODE_TONE = { RUNNING: 'agent', PAUSED: 'warn', HALTED: 'crit' } as const

function describe(phase: Phase): { text: string; detail?: string; tone: 'quiet' | 'warn' | 'crit'; urgent: boolean } | null {
  switch (phase.kind) {
    case 'idle':
      return null
    case 'pending':
      return { text: `${phase.request.action} requested ${formatTime(phase.request.at)} · waiting for the runner`, tone: 'warn',
               urgent: phase.request.action === 'KILL' }
    case 'no_answer':
      return { text: 'No answer from the runner in 15 s. It may not be running: the broker may still hold positions.',
               tone: 'crit', urgent: true }
    case 'failed': {
      const n = phase.ack.failed.length
      return { text: `${phase.ack.action}: ${n} ${n === 1 ? 'close' : 'closes'} failed · retried every 5 s`, tone: 'crit', urgent: true,
               detail: phase.ack.failed.map((f) => `${f.market} ticket ${f.ticket}: ${f.error ?? 'failed'}`).join('\n') }
    }
    case 'refused':
      return { text: `${phase.ack.action} refused by the runner: ${phase.ack.error}`, tone: 'crit', urgent: true }
    case 'done': {
      const a = phase.ack
      const counts = a.action === 'KILL' ? `: closed ${a.closed.length}, cancelled ${a.cancelled.length}, failed ${a.failed.length}` : ''
      return { text: `${a.action} done by the runner ${formatTime(a.at)}${counts}`, tone: 'quiet', urgent: a.action === 'KILL' }
    }
  }
}

function refusal(error: unknown): string | null {
  if (!error) return null
  if (error instanceof ApiError && error.body && typeof error.body === 'object' && 'detail' in error.body) {
    return `Refused: ${String((error.body as { detail: unknown }).detail)}`
  }
  return error instanceof Error ? error.message : String(error)
}

export function ControlBar({ now }: { now?: Date }) {
  const control = useControl()
  const send = useSendControl()
  const live = useNow(1000, now === undefined)
  const [killOpen, setKillOpen] = useState(false)
  const state = control.data?.state === 'OK' ? control.data.data : null
  const mode = state?.mode ?? 'RUNNING'
  const waiting = Boolean(state?.pending) || send.isPending
  const said = state ? describe(controlPhase(state, now ?? live)) : null
  const ask = (action: ControlAction, note: string | null = null) => send.mutate({ action, note })
  const refused = refusal(send.error)

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Tag tone={MODE_TONE[mode]}>{mode.toLowerCase()}</Tag>
      {said && (
        <span title={said.detail} className={cn('text-small', said.tone === 'crit' ? 'text-crit' : said.tone === 'warn' ? 'text-warn' : 'text-ink-2')}>
          <span data-testid="control-phase">{said.text}</span>
        </span>
      )}
      {refused && <span className="text-small text-crit">{refused}</span>}
      {mode === 'RUNNING' ? (
        <button type="button" disabled={waiting} onClick={() => ask('PAUSE')}
          className="rounded-ctl border border-edge px-2 py-0.5 text-ink disabled:opacity-50">Pause entries</button>
      ) : (
        <button type="button" disabled={waiting} onClick={() => ask('RESUME')}
          className="rounded-ctl border border-edge px-2 py-0.5 text-ink disabled:opacity-50">Resume</button>
      )}
      <button type="button" onClick={() => setKillOpen(true)}
        className="rounded-ctl border border-crit bg-crit-soft px-2 py-0.5 font-semibold text-ink">
        <span aria-hidden="true">■ </span>Kill
      </button>
      <KillDialog open={killOpen} onClose={() => setKillOpen(false)} onKill={(note) => { setKillOpen(false); ask('KILL', note) }} />
      <span role="status" aria-label="Control" className="sr-only">{said && !said.urgent ? said.text : ''}</span>
      <span role="alert" aria-label="Control" className="sr-only">{said && said.urgent ? said.text : ''}</span>
    </span>
  )
}
