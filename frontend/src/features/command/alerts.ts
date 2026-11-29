'use client'
/**
 * The alerts (frontend-suite Requirement 4.5): each state change, each REFUSED or MISSED order, a CLOSE_FAILED, a
 * STALE runner and each control the runner acted on, newest first, each linking to its place in the Journal.
 *
 * They are read from the answers already on screen (the runner's status and the control), so they hold what the
 * Console has seen since it opened; the Journal (task 480) holds the whole history.
 */
import { useEffect, useState } from 'react'

import type { ControlEnvelope, StatusEnvelope } from '@/api/client'

export type Alert = { id: string; at: string; tone: 'info' | 'warn' | 'crit'; text: string; detail?: string | null; href: string }

const words = (state: string) => state.replace('_', ' ')
const TONE: Record<string, Alert['tone']> = { REFUSED: 'warn', MISSED: 'warn', CLOSE_FAILED: 'crit' }

/** The alerts in the answers now: a pure function of them. */
export function alertsFrom(status?: StatusEnvelope | null, control?: ControlEnvelope | null): Alert[] {
  const out: Alert[] = []
  const data = status?.data
  if (status?.state === 'STALE' && status.as_of) {
    out.push({ id: `stale-${status.as_of}`, at: status.as_of, tone: 'crit', text: 'The runner\'s status is stale',
               detail: 'no new cycle in its time: is the runner still running?', href: '/' })
  }
  for (const m of data?.markets ?? []) {
    for (const move of m.new) {
      out.push({ id: `move-${m.market}-${move.at}-${move.to}`, at: move.at, tone: 'info',
                 text: `${m.market} ${words(move.frm)} → ${words(move.to)}`, detail: move.reason,
                 href: `/journal?market=${m.market}` })
    }
    for (const e of m.broker_events ?? []) {
      out.push({ id: `broker-${e.order_id}-${e.event}`, at: data!.at, tone: TONE[e.event] ?? 'info',
                 text: `${m.market} ${e.event}${e.reason ? ` · ${e.reason}` : ''}`, detail: e.trade_id ? `ticket ${e.trade_id}` : null,
                 href: `/journal?order=${e.order_id ?? ''}` })
    }
  }
  const ack = control?.data?.ack
  if (ack) {
    const done = `closed ${ack.closed.length}, cancelled ${ack.cancelled.length}, failed ${ack.failed.length}`
    out.push({ id: `control-${ack.seq}-${ack.at}`, at: ack.at, tone: ack.action === 'KILL' || ack.failed.length ? 'crit' : 'info',
               text: ack.error ? `${ack.action} refused by the runner` : `${ack.action} done by the runner: now ${ack.mode}`,
               detail: ack.error ?? done, href: '/journal?kind=control' })
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
}

/** The alerts seen since the Console opened, newest first, at most `limit`. */
export function useAlerts(status?: StatusEnvelope | null, control?: ControlEnvelope | null, limit = 50): Alert[] {
  const [seen, setSeen] = useState<Alert[]>([])
  useEffect(() => {
    const fresh = alertsFrom(status, control)
    if (fresh.length === 0) return
    setSeen((prev) => {
      const known = new Set(prev.map((a) => a.id))
      const added = fresh.filter((a) => !known.has(a.id))
      return added.length ? [...added, ...prev].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, limit) : prev
    })
  }, [status, control, limit])
  return seen
}
