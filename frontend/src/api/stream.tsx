'use client'
/**
 * The live stream (frontend-suite Requirements 5.1-5.3, FE-D3): the Console API's server-sent events, each naming the
 * topic of a file that changed. An event refetches only that topic's queries (a query's key starts with its topic).
 *
 * When the stream drops, the client reconnects with backoff (1, 2, 5, 10, then 30 s) and, meanwhile, refetches every
 * open query every 15 s. Once it is back it refetches once, to catch up on what it missed, and stops polling.
 */
import { useQueryClient } from '@tanstack/react-query'
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'

export const BACKOFF_S = [1, 2, 5, 10, 30]
export const POLL_MS = 15_000
/** How many quick retries count as reconnecting; after them the Console says it is polling. */
const QUICK_RETRIES = 4

export type StreamMode = 'connecting' | 'live' | 'reconnecting' | 'polling'
export type StreamState = { mode: StreamMode; retryInS?: number }

/** What the client needs of an EventSource (tests drive a fake). */
export type Source = {
  onopen: ((event: Event) => void) | null
  onmessage: ((event: MessageEvent) => void) | null
  onerror: ((event: Event) => void) | null
  close: () => void
}

/** `journal:XAUUSD` → `['journal', 'XAUUSD']`: the prefix of every query the topic concerns. */
export function topicKey(topic: string): string[] {
  return topic.split(':')
}

/**
 * Queries read from more than one file: the broker book's divergence reads the journals and the bridge too, and the
 * Journal's timeline (and its chains) merges the journals, the bridge, the ledger, the controls and the calls.
 */
const FEEDS: Record<string, string[][]> = {
  // the ledger's divergence reads the journals; the budget reads the runner's risk; the Compass, the runner's call
  status: [['ledger'], ['account'], ['calls']],
  bridge: [['ledger'], ['timeline']],
  // the chart's Machine and Thesis layers; the Scorecard's paper copy
  journal: [['ledger'], ['timeline'], ['machine'], ['scorecard']],
  ledger: [['timeline'], ['scorecard']],
  control: [['timeline']],
  calls: [['timeline'], ['scorecard']],
  account: [['scorecard']],                                      // the equity snapshots are written at each sync
}

/** Every query key a topic's event refreshes: its own, and what it feeds. */
export function topicKeys(topic: string): string[][] {
  return [topicKey(topic), ...(FEEDS[topicKey(topic)[0]] ?? [])]
}

type Options = {
  url: string
  connect: (url: string) => Source
  onTopic: (topic: string) => void
  onRefetchAll: () => void
  onState: (state: StreamState) => void
}

export class StreamClient {
  private source: Source | null = null
  private attempt = 0
  private retry: ReturnType<typeof setTimeout> | null = null
  private poll: ReturnType<typeof setInterval> | null = null
  private stopped = false

  constructor(private readonly options: Options) {}

  start(): void {
    this.stopped = false
    this.options.onState({ mode: 'connecting' })
    this.open()
  }

  stop(): void {
    this.stopped = true
    if (this.retry) clearTimeout(this.retry)
    this.stopPolling()
    this.source?.close()
    this.source = null
  }

  private open(): void {
    if (this.stopped) return
    const source = this.options.connect(this.options.url)
    this.source = source
    source.onopen = () => {
      const recovering = this.attempt > 0
      this.attempt = 0
      this.stopPolling()
      this.options.onState({ mode: 'live' })
      if (recovering) this.options.onRefetchAll()
    }
    source.onmessage = (event) => {
      try {
        const { topic } = JSON.parse(String(event.data)) as { topic?: unknown }
        if (typeof topic === 'string') this.options.onTopic(topic)
      } catch {
        // not one of ours: ignore it
      }
    }
    source.onerror = () => {
      source.close()
      if (this.source === source) this.down()
    }
  }

  private down(): void {
    if (this.stopped) return
    const wait = BACKOFF_S[Math.min(this.attempt, BACKOFF_S.length - 1)]
    this.attempt += 1
    this.options.onState({ mode: this.attempt <= QUICK_RETRIES ? 'reconnecting' : 'polling', retryInS: wait })
    if (!this.poll) this.poll = setInterval(() => this.options.onRefetchAll(), POLL_MS)
    this.retry = setTimeout(() => this.open(), wait * 1000)
  }

  private stopPolling(): void {
    if (this.poll) clearInterval(this.poll)
    this.poll = null
  }
}

export const StreamContext = createContext<StreamState>({ mode: 'connecting' })

export function useStreamState(): StreamState {
  return useContext(StreamContext)
}

const browserSource = (url: string): Source => new EventSource(url)

/** Runs the stream for the Console's queries; `connect` is the browser's EventSource unless a test gives its own. */
export function StreamProvider({ children, url = '/api/stream', connect = browserSource }:
  { children: ReactNode; url?: string; connect?: (url: string) => Source }) {
  const queryClient = useQueryClient()
  const [state, setState] = useState<StreamState>({ mode: 'connecting' })
  useEffect(() => {
    const client = new StreamClient({
      url,
      connect,
      onTopic: (topic) => {
        for (const queryKey of topicKeys(topic)) void queryClient.invalidateQueries({ queryKey })
      },
      onRefetchAll: () => { void queryClient.invalidateQueries() },
      onState: setState,
    })
    client.start()
    return () => client.stop()
  }, [queryClient, url, connect])
  return <StreamContext.Provider value={state}>{children}</StreamContext.Provider>
}
