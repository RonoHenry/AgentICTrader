/**
 * The live stream in the Console (frontend-suite Requirements 5.2, 5.3): an event refetches only its topic's
 * queries; a drop reconnects with backoff (1, 2, 5, 10, then 30 s) and polls every 15 s meanwhile.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BACKOFF_S, POLL_MS, type Source, StreamClient, StreamProvider, type StreamState, topicKey, topicKeys, useStreamState } from './stream'

/** A stand-in for EventSource the test drives. */
class FakeSource implements Source {
  static made: FakeSource[] = []
  onopen: ((e: Event) => void) | null = null
  onmessage: ((e: MessageEvent) => void) | null = null
  onerror: ((e: Event) => void) | null = null
  closed = false
  constructor(readonly url: string) { FakeSource.made.push(this) }
  close() { this.closed = true }
  open() { this.onopen?.(new Event('open')) }
  send(topic: string) { this.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ topic, at: '2026-12-01T14:02:11.000Z' }) })) }
  drop() { this.onerror?.(new Event('error')) }
}
const latest = () => FakeSource.made[FakeSource.made.length - 1]

function client() {
  const topics: string[] = []
  const states: StreamState[] = []
  let refetches = 0
  const c = new StreamClient({ url: '/api/stream', connect: (url) => new FakeSource(url), onTopic: (t) => topics.push(t),
    onRefetchAll: () => { refetches += 1 }, onState: (s) => states.push(s) })
  return { c, topics, states, refetches: () => refetches }
}

beforeEach(() => {
  FakeSource.made = []
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('the stream client', () => {
  it('connects, is live on open, and passes each topic on', () => {
    const { c, topics, states } = client()
    c.start()
    expect(states.at(-1)?.mode).toBe('connecting')
    latest().open()
    expect(states.at(-1)?.mode).toBe('live')
    latest().send('bridge')
    latest().send('journal:XAUUSD')
    expect(topics).toEqual(['bridge', 'journal:XAUUSD'])
  })

  it('ignores a message that is not an event', () => {
    const { c, topics } = client()
    c.start()
    latest().open()
    latest().onmessage?.(new MessageEvent('message', { data: 'not json' }))
    expect(topics).toEqual([])
  })

  it('reconnects with backoff 1, 2, 5, 10, then 30 s', () => {
    const { c, states } = client()
    c.start()
    const waits: number[] = []
    for (let i = 0; i < 6; i++) {
      latest().drop()
      const wait = states.at(-1)!.retryInS!
      waits.push(wait)
      act(() => { vi.advanceTimersByTime(wait * 1000) })
    }
    expect(waits).toEqual([1, 2, 5, 10, 30, 30])
    expect(BACKOFF_S).toEqual([1, 2, 5, 10, 30])
    expect(FakeSource.made).toHaveLength(7)
    expect(FakeSource.made.slice(0, 6).every((s) => s.closed)).toBe(true)
  })

  it('says reconnecting for the first tries, then polling', () => {
    const { c, states } = client()
    c.start()
    const modes: string[] = []
    for (let i = 0; i < 5; i++) {
      latest().drop()
      modes.push(states.at(-1)!.mode)
      act(() => { vi.advanceTimersByTime(states.at(-1)!.retryInS! * 1000) })
    }
    expect(modes).toEqual(['reconnecting', 'reconnecting', 'reconnecting', 'reconnecting', 'polling'])
  })

  it('polls every 15 s while down, stops when live again, and catches up once on reconnect', () => {
    const { c, refetches } = client()
    c.start()
    latest().open()
    latest().drop()
    expect(POLL_MS).toBe(15_000)
    act(() => { vi.advanceTimersByTime(1000) })                 // the retry: a new source, not open yet
    latest().drop()
    act(() => { vi.advanceTimersByTime(14_000) })               // 15 s since the drop
    expect(refetches()).toBe(1)
    latest().open()                                             // the retry made at 3 s connects
    expect(refetches()).toBe(2)                                 // the catch-up on reconnect
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(refetches()).toBe(2)                                 // no polling while live
  })

  it('stops cleanly', () => {
    const { c } = client()
    c.start()
    latest().drop()
    c.stop()
    act(() => { vi.advanceTimersByTime(120_000) })
    expect(FakeSource.made).toHaveLength(1)
    expect(latest().closed).toBe(true)
  })

  it('maps a topic to its query key', () => {
    expect(topicKey('status')).toEqual(['status'])
    expect(topicKey('journal:XAUUSD')).toEqual(['journal', 'XAUUSD'])
  })

  it('also refreshes what a topic feeds: the broker book reads the journals and the bridge', () => {
    // the budget reads the runner's risk; the Compass reads which call the runner trades on
    expect(topicKeys('status')).toEqual([['status'], ['ledger'], ['account'], ['calls']])
    expect(topicKeys('bridge')).toEqual([['bridge'], ['ledger'], ['timeline']])
    expect(topicKeys('journal:XAUUSD')).toEqual([['journal', 'XAUUSD'], ['ledger'], ['timeline'], ['machine'], ['scorecard']])
    expect(topicKeys('ledger')).toEqual([['ledger'], ['timeline'], ['scorecard']])
    expect(topicKeys('control')).toEqual([['control'], ['timeline']])
  })

  it('refreshes the Journal\'s timeline and chains with every file it merges', () => {
    for (const topic of ['journal:US500', 'bridge', 'ledger', 'control', 'calls']) {
      expect(topicKeys(topic)).toContainEqual(['timeline'])
    }
    expect(topicKeys('account')).not.toContainEqual(['timeline'])
  })

  it('refreshes the Scorecard with every file it reads: the calls, the ledger, the journals and the account', () => {
    for (const topic of ['calls', 'ledger', 'journal:XAUUSD', 'account']) {
      expect(topicKeys(topic)).toContainEqual(['scorecard'])
    }
    expect(topicKeys('control')).not.toContainEqual(['scorecard'])
  })
})

function StateText() {
  const s = useStreamState()
  return <p>{s.mode}</p>
}

describe('the stream in the app', () => {
  it('invalidates only the queries of the topic that changed', () => {
    const qc = new QueryClient()
    for (const key of [['status'], ['status', 'meta'], ['bridge'], ['journal', 'XAUUSD'], ['journal', 'EURUSD']]) {
      qc.setQueryData(key, { state: 'OK' })
    }
    render(<QueryClientProvider client={qc}><StreamProvider connect={(url) => new FakeSource(url)}><StateText /></StreamProvider></QueryClientProvider>)
    act(() => latest().open())
    expect(screen.getByText('live')).toBeInTheDocument()
    act(() => latest().send('journal:XAUUSD'))
    const invalid = (key: string[]) => qc.getQueryState(key)?.isInvalidated
    expect(invalid(['journal', 'XAUUSD'])).toBe(true)
    expect([['journal', 'EURUSD'], ['bridge'], ['status']].map(invalid)).toEqual([false, false, false])
    act(() => latest().send('status'))
    expect(invalid(['status'])).toBe(true)
    expect(invalid(['status', 'meta'])).toBe(true)              // the meta reads the runner's status
  })
})
