'use client'
/**
 * The halt banner (frontend-suite Requirement 10.7): while the runner is HALTED, a red band under the top bar on every
 * screen says so, when, and what still runs, with Resume. It survives a reload: it is read from the runner's files.
 */
import { useControl, useSendControl } from '@/api/queries'
import { formatTime, zoneLabel } from '@/lib/time'

export function HaltBanner() {
  const control = useControl()
  const send = useSendControl()
  const state = control.data?.state === 'OK' ? control.data.data : null
  if (state?.mode !== 'HALTED') return null
  const when = state.ack?.at
  return (
    <section aria-label="Halted" className="flex flex-wrap items-center gap-3 border-b border-crit bg-crit-soft px-3 py-1.5 text-ink">
      <p className="flex-1">
        <span className="font-semibold">Halted by you{when ? ` at ${formatTime(when)} ${zoneLabel()}` : ''}</span>
        : nothing is sent · the machine keeps running on paper.
      </p>
      <button type="button" disabled={Boolean(state.pending) || send.isPending} onClick={() => send.mutate({ action: 'RESUME' })}
        className="rounded-ctl border border-edge bg-panel px-3 py-0.5 text-ink disabled:opacity-50">Resume</button>
    </section>
  )
}
