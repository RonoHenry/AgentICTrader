'use client'
/**
 * The top bar (frontend-suite Requirement 1.2): on every screen, whether the runner is alive, which side it trades
 * and from where, which broker, the NY clock with the trading day and the engine's window, the stream, and the
 * controls. It never scrolls away.
 *
 * Pause and the kill switch live here (features/control, task 479), so they are one press away on every screen.
 */
import { Keyboard } from 'lucide-react'
import { useEffect, useId, useState } from 'react'

import type { MarketStatus, Schemas, StatusEnvelope } from '@/api/client'
import { useMeta, useStatus } from '@/api/queries'
import { type StreamState, useStreamState } from '@/api/stream'
import { Age } from '@/ds/numbers'
import { Tag } from '@/ds/Tag'
import { engineWindow, formatTime, formatTradingDate, tradingDate, zoneLabel } from '@/lib/time'
import { ControlBar } from '@/features/control/ControlBar'
import { useNow } from '@/lib/useNow'
import { cn } from '@/lib/utils'

import { onPref } from '@/lib/prefs'

import { applyTheme, readTheme, saveTheme, THEME_CHOICES, THEME_KEY, type ThemeChoice } from './theme'

type Beat = 'LOADING' | 'OFFLINE' | 'OK' | 'STALE' | 'NO_DATA' | 'UNREADABLE'
const DOT: Record<Beat, string> = {
  LOADING: 'bg-ink-3', OFFLINE: 'bg-crit', OK: 'bg-agent', STALE: 'bg-warn', NO_DATA: 'bg-ink-3', UNREADABLE: 'bg-crit',
}

function beatOf(status: ReturnType<typeof useStatus>): Beat {
  if (status.isError) return 'OFFLINE'
  if (!status.data) return 'LOADING'
  return status.data.state
}

function Heartbeat({ beat, envelope, now }: { beat: Beat; envelope?: StatusEnvelope; now: Date | null }) {
  const at = envelope?.data?.at ?? envelope?.as_of ?? null
  const text = {
    LOADING: <>Runner …</>,
    OFFLINE: <>API offline</>,
    OK: <>Runner · cycle {formatTime(at)} · <Age asOf={at} now={now ?? undefined} /> ago</>,
    STALE: <>Runner stale · last cycle {formatTime(at)} · <Age asOf={at} now={now ?? undefined} /> ago</>,
    NO_DATA: <>No runner yet</>,
    UNREADABLE: <>Runner status unreadable</>,
  }[beat]
  return (
    <span data-testid="heartbeat" data-state={beat} title={beat === 'NO_DATA' ? envelope?.error ?? undefined : undefined}
      className={cn('inline-flex items-center gap-1.5', beat === 'STALE' ? 'text-warn' : beat === 'OFFLINE' || beat === 'UNREADABLE' ? 'text-crit' : 'text-ink')}>
      <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', DOT[beat], beat === 'OK' && 'motion-safe:animate-pulse')} />
      {text}
    </span>
  )
}

const STREAM_TEXT = (s: StreamState) => ({
  live: 'Stream live',
  connecting: 'Stream connecting',
  reconnecting: `Stream reconnecting · retry in ${s.retryInS ?? 1} s · polling every 15 s`,
  polling: 'Stream down · polling every 15 s',
}[s.mode])

function sourceOf(data?: Schemas['RunnerStatus'] | null) {
  if (!data?.source) return { text: '—', unvalidated: false }
  const text = data.source === 'CALL' ? 'your calls' : data.source === 'NONE' ? 'none'
    : data.source.startsWith('FILE:') ? `file ${data.source.slice(5).split(/[\\/]/).pop()}` : data.source
  return { text, unvalidated: data.validated === false || data.source.startsWith('FILE:') }
}

function brokerOf(data?: Schemas['RunnerStatus'] | null): { text: string; label: string } {
  if (!data) return { text: '—', label: 'Broker: not known' }
  const toBroker = data.broker === 'mt5' || data.markets.some((m: MarketStatus) => m.broker_events !== null && m.broker_events !== undefined)
  if (!toBroker) return { text: 'paper', label: 'Broker: paper only' }
  // The login is never shown whole: its last four digits are enough to tell the demo from another account.
  return data.login_tail
    ? { text: `MT5 ••${data.login_tail}`, label: `Broker: MT5, login ending ${data.login_tail}` }
    : { text: 'MT5', label: 'Broker: MT5' }
}

function ThemeSelect() {
  const id = useId()
  const [choice, setChoice] = useState<ThemeChoice>('system')
  // Re-applied once mounted as well: the boot script set it before paint, and a render React had to redo from scratch
  // would have dropped it from <html>.
  useEffect(() => {
    const read = () => { const saved = readTheme(); setChoice(saved); applyTheme(saved) }
    read()
    return onPref(THEME_KEY, read)                       // Settings changed it
  }, [])
  const names: Record<ThemeChoice, string> = { system: 'System', dark: 'Dark', light: 'Light', solarized: 'Solarized Dark' }
  return (
    <span className="inline-flex items-center">
      <label htmlFor={id} className="sr-only">Theme</label>
      <select id={id} value={choice} onChange={(e) => { const next = e.target.value as ThemeChoice; setChoice(next); saveTheme(next) }}
        className="rounded-ctl border border-edge bg-panel-2 px-1.5 py-0.5 text-small text-ink">
        {THEME_CHOICES.map((c) => <option key={c} value={c}>{names[c]}</option>)}
      </select>
    </span>
  )
}

export function TopBar({ now, onHelp }: { now?: Date; onHelp?: () => void }) {
  const status = useStatus()
  const meta = useMeta()
  const stream = useStreamState()
  const live = useNow(1000, now === undefined)
  const at = now ?? live
  const beat = beatOf(status)
  const data = status.data?.data
  const source = sourceOf(data)
  const engine = meta.data?.data?.engine
  const entry = engine && at ? engineWindow(at, [engine.window_hours[0], engine.window_hours[1]], engine.weekdays_only) : null
  const announce = beat === 'STALE' ? 'The runner\'s status is stale.' : beat === 'OFFLINE' ? 'The Console API isn\'t answering.' : ''

  return (
    <header className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-panel px-3 py-1.5 text-small text-ink-2">
      <span className="font-semibold text-body text-ink"><span aria-hidden="true" className="text-agent">◆</span> AgentICTrader</span>
      <Heartbeat beat={beat} envelope={status.data} now={at} />
      <span data-testid="stream" className={cn(stream.mode === 'live' ? 'text-ink-2' : 'text-warn')}>{STREAM_TEXT(stream)}</span>
      <span data-testid="source" className="inline-flex items-center gap-1.5">
        Side: <span className="text-ink">{source.text}</span>
        {source.unvalidated && <Tag tone="warn">unvalidated</Tag>}
      </span>
      <span data-testid="broker" role="group" aria-label={brokerOf(data).label}>
        Broker: <span className="font-num text-ink">{brokerOf(data).text}</span>
      </span>
      <span data-testid="clock" className="font-num tabular-nums">
        {at ? (
          <><span className="text-ink">{formatTime(at.toISOString(), { seconds: false })} {zoneLabel()}</span> · trading day {formatTradingDate(tradingDate(at, engine?.day_open_hour ?? 17))}</>
        ) : <span className="text-ink-3">NY clock …</span>}
      </span>
      <span data-testid="window" className={cn(entry?.open ? 'text-ink' : 'text-ink-3')}>
        {engine && entry ? `${engine.version.toUpperCase()} window ${entry.open ? 'open' : 'shut'} · ${entry.next}` : ''}
      </span>
      <span className="ml-auto inline-flex items-center gap-2">
        <ControlBar now={now} />

        {onHelp && (
          <button type="button" onClick={onHelp} aria-label="Keys (?)"
            className="inline-flex h-6 w-6 items-center justify-center rounded-ctl border border-edge text-ink-2 hover:text-ink">
            <Keyboard aria-hidden="true" size={14} />
          </button>
        )}
        <ThemeSelect />
      </span>
      <div role="alert" aria-label="Runner" className="sr-only">{announce}</div>
    </header>
  )
}
