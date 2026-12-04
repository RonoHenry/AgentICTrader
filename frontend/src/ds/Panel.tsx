'use client'
/**
 * The panel: every screen's unit (frontend-suite Requirements 2.1, 3.1, 3.2). It takes the API's answer and renders
 * its state itself, so a screen can't forget one:
 *
 *   LOADING     a skeleton of the body, and OFFLINE after 10 s without an answer
 *   OFFLINE     the API refused or didn't answer: what it said, and how to start it
 *   NO_DATA     what is missing and what produces it (the envelope's error)
 *   UNREADABLE  the file and what failed
 *   STALE       the data, dimmed by its colour (grayscale, never opacity: the text keeps 4.5:1), with its age
 *   OK          the data
 *
 * The answer is a TanStack query result over an envelope; without one the panel is a plain frame.
 */
import { type ReactNode, useEffect, useId, useState } from 'react'

import { formatAge } from '@/lib/format'
import { cn } from '@/lib/utils'

import { Provenance } from './Provenance'

export type EnvelopeState = 'OK' | 'NO_DATA' | 'STALE' | 'UNREADABLE'
export type Envelope<T> = {
  state: EnvelopeState
  as_of?: string | null
  source: string
  age_s?: number | null
  data?: T | null
  error?: string | null
}
export type Answer<T> = { status: 'pending' | 'error' | 'success'; data?: Envelope<T>; error?: unknown }
export type PanelView = 'LOADING' | 'OFFLINE' | EnvelopeState

export function panelView<T>(answer: Answer<T> | undefined, waitedTooLong: boolean): PanelView {
  if (!answer) return 'OK'
  if (answer.status === 'error') return 'OFFLINE'
  if (answer.status === 'pending' || !answer.data) return waitedTooLong ? 'OFFLINE' : 'LOADING'
  return answer.data.state
}

type PanelProps<T> = {
  title: string
  aside?: ReactNode
  answer?: Answer<T>
  /** How long a first answer may take before the panel says OFFLINE (Requirement 3.2). */
  offlineAfterMs?: number
  /** STALE data is dimmed by default (its colour, not its contrast); a chart of recorded bars keeps its colours. */
  dimStale?: boolean
  level?: 2 | 3
  className?: string
  children: ReactNode | ((data: T, envelope: Envelope<T>) => ReactNode)
}

function message(error: unknown): string | null {
  if (error === undefined || error === null) return null
  return error instanceof Error ? error.message : String(error)
}

/** Old data looks old by losing its colour, not its contrast: opacity would drop the text below 4.5:1 (task 495). */
const DIMMED = 'grayscale'

export function Panel<T>({ title, aside, answer, offlineAfterMs = 10_000, dimStale = true, level = 2, className,
  children }: PanelProps<T>) {
  const id = useId()
  const pending = answer?.status === 'pending'
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    setWaited(false)
    if (!pending || !Number.isFinite(offlineAfterMs)) return
    const timer = setTimeout(() => setWaited(true), offlineAfterMs)
    return () => clearTimeout(timer)
  }, [pending, offlineAfterMs])

  const view = panelView(answer, waited)
  const envelope = answer?.data
  const Heading = level === 2 ? 'h2' : 'h3'
  const content = (data: T | null | undefined) => {
    if (typeof children !== 'function') return children
    if (data === null || data === undefined || !envelope) return <p className="text-ink-2">Nothing written yet.</p>
    return children(data, envelope)
  }

  let body: ReactNode
  if (view === 'LOADING') {
    body = (
      <>
        <div aria-hidden="true" className="space-y-2">
          {['w-2/3', 'w-1/2', 'w-3/4'].map((w) => <div key={w} className={cn('h-3 animate-pulse rounded bg-panel-3', w)} />)}
        </div>
        <span className="sr-only">Loading {title}</span>
      </>
    )
  } else if (view === 'OFFLINE') {
    const said = message(answer?.error)
    body = (
      <div className="space-y-1.5">
        <p className="text-crit">The Console API isn&apos;t answering{said ? '.' : `: no answer in ${Math.round(offlineAfterMs / 1000)} s.`}</p>
        {said && <p className="font-num text-small text-ink-2">{said}</p>}
        <p className="text-small text-ink-3">Start it with <code className="font-num">python -m console_api</code> (127.0.0.1:8780).</p>
        {envelope?.data != null && <div data-dimmed className={DIMMED}>{content(envelope.data)}</div>}
      </div>
    )
  } else if (view === 'NO_DATA') {
    body = <p className="text-ink-2">{envelope?.error ?? 'Nothing written yet.'}</p>
  } else if (view === 'UNREADABLE') {
    body = (
      <div className="space-y-1">
        <p className="text-crit">Can&apos;t read <code className="font-num">{envelope?.source}</code>:</p>
        <p className="font-num text-small text-ink-2">{envelope?.error}</p>
      </div>
    )
  } else if (view === 'STALE') {
    body = (
      <>
        <p className="mb-2 text-small text-warn">Stale: written {formatAge(envelope?.age_s)} ago.</p>
        {dimStale ? <div data-dimmed className={DIMMED}>{content(envelope?.data)}</div> : <div>{content(envelope?.data)}</div>}
      </>
    )
  } else {
    body = content(envelope?.data)
  }

  return (
    <section
      aria-labelledby={`${id}-title`}
      aria-busy={view === 'LOADING' ? true : undefined}
      data-state={view}
      className={cn('rounded-panel border border-line bg-panel', className)}
    >
      <header className="flex min-h-10 items-center justify-between gap-2 border-b border-line px-3 py-1.5">
        <Heading id={`${id}-title`} className="text-title font-semibold text-ink">{title}</Heading>
        <div className="flex items-center gap-2 text-small text-ink-3">
          {aside}
          {envelope && <Provenance source={envelope.source} asOf={envelope.as_of} stale={view === 'STALE'} />}
        </div>
      </header>
      <div className="p-3">{body}</div>
    </section>
  )
}
