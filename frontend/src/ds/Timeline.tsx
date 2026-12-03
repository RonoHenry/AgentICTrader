'use client'
/**
 * The Journal's entries in time order (frontend-suite Requirement 11): each with its NY time, its kind, its market,
 * what happened and, in the agent's voice, why. An entry can be selected to show its chain.
 *
 * Past `virtualAbove` entries only the rows in view are rendered (Requirements 11.6, 19.4), each at `rowHeight`, so a
 * week of entries scrolls smoothly. With `onSelect` the rows are buttons the arrows walk (↑ ↓ Home End, one tab stop);
 * `onEndReached` asks for older entries as the last rows come into view.
 */
import { observeElementRect, useVirtualizer } from '@tanstack/react-virtual'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'

import { useRowHeight } from '@/lib/density'
import { formatTime } from '@/lib/time'
import { cn } from '@/lib/utils'

export const KINDS = {
  transition: { label: 'Machine', glyph: '◆' },
  intent: { label: 'Intent', glyph: '→' },
  fill: { label: 'Fill', glyph: '▸' },
  exit: { label: 'Exit', glyph: '✕' },
  bridge: { label: 'Bridge', glyph: '⇄' },
  broker: { label: 'Broker', glyph: '▣' },
  control: { label: 'Control', glyph: '■' },
  call: { label: 'Call', glyph: '⌖' },
} as const

export type Entry = {
  id: string
  at: string
  kind: keyof typeof KINDS
  market?: string | null
  title: string
  detail?: string | null
}

function Row({ entry }: { entry: Entry }) {
  const kind = KINDS[entry.kind]
  return (
    <>
      <time dateTime={entry.at} className="font-num tabular-nums text-ink-3">{formatTime(entry.at)}</time>
      <span className="inline-flex items-center gap-1 text-label uppercase text-ink-2">
        <span aria-hidden="true">{kind.glyph}</span>{kind.label}
      </span>
      <span className="font-num text-ink-2">{entry.market ?? '—'}</span>
      <span className="col-span-3 min-w-0 text-ink md:col-span-1"
        title={entry.detail ? `${entry.title}\n${entry.detail}` : entry.title}>
        <span className="block truncate">{entry.title}</span>
        {/* narrow screens keep two lines a row (the row's height is fixed once virtualised): the detail is in its title */}
        {entry.detail && <span className="hidden truncate font-voice text-ink-2 md:block">{entry.detail}</span>}
      </span>
    </>
  )
}

// Narrow: time, kind and market on one line, what happened under them. From md: four columns.
const GRID = 'grid w-full grid-cols-[auto_auto_minmax(0,1fr)] items-baseline gap-x-2 gap-y-0.5 px-2 py-[var(--row-y)] text-left '
  + 'md:grid-cols-[7rem_6rem_5rem_minmax(0,1fr)]'

type Props = {
  label: string
  entries: Entry[]
  selected?: string | null
  onSelect?: (id: string) => void
  onEndReached?: () => void
  /** The scroll height once the list is virtualised. */
  height?: number
  virtualAbove?: number
  rowHeight?: number
}

export function Timeline({ label, entries, selected, onSelect, onEndReached, height = 560, virtualAbove = 500,
  rowHeight: given }: Props) {
  const density = useRowHeight(52, 46)                     // an entry's two lines, less 6 px of padding when compact
  const rowHeight = given ?? density
  const scroll = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const chosen = entries.findIndex((e) => e.id === selected)
  const [active, setActive] = useState(Math.max(0, chosen))
  const virtual = entries.length > virtualAbove

  const virtualizer = useVirtualizer({
    count: virtual ? entries.length : 0,
    getScrollElement: () => scroll.current,
    estimateSize: () => rowHeight,
    overscan: 8,
    initialRect: { width: 0, height },
    // A box not laid out yet (jsdom, a hidden pane) measures 0 high: count it as its height until it is.
    observeElementRect: (instance, report) =>
      observeElementRect(instance, (rect) => report(rect.height > 0 ? rect : { width: rect.width, height })),
  })
  const items = virtual ? virtualizer.getVirtualItems() : entries.map((_, index) => ({ index, start: 0, end: 0 }))
  const padTop = virtual ? (items[0]?.start ?? 0) : 0
  const padBottom = virtual ? virtualizer.getTotalSize() - (items.at(-1)?.end ?? 0) : 0
  const last = items.at(-1)?.index ?? -1
  const stop = Math.min(active, entries.length - 1)          // the one row Tab reaches

  useEffect(() => {
    if (onEndReached && entries.length > 0 && last >= entries.length - 10) onEndReached()
  }, [last, entries.length, onEndReached])

  const focusRow = (index: number) => {
    const i = Math.max(0, Math.min(entries.length - 1, index))
    setActive(i)
    const find = () => list.current?.querySelector<HTMLElement>(`[data-index="${i}"] button`)
    const row = find()
    if (row) row.focus()
    else if (virtual) {
      virtualizer.scrollToIndex(i)
      requestAnimationFrame(() => find()?.focus())
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLOListElement>) => {
    const moves: Record<string, number> = { ArrowDown: active + 1, ArrowUp: active - 1, Home: 0, End: entries.length - 1 }
    if (onSelect && event.key in moves) {
      event.preventDefault()
      focusRow(moves[event.key])
    }
  }

  return (
    <div ref={scroll} className="overflow-auto" style={{ maxHeight: height }}>
      <ol ref={list} aria-label={label} onKeyDown={onKeyDown} className="divide-y divide-line"
        style={virtual ? { paddingTop: padTop, paddingBottom: padBottom } : undefined}>
        {items.map(({ index }) => {
          const entry = entries[index]
          return (
            <li key={entry.id} data-index={index} style={virtual ? { height: rowHeight } : undefined}>
              {onSelect ? (
                <button type="button" aria-current={selected === entry.id ? 'true' : undefined}
                  tabIndex={index === stop ? 0 : -1} onFocus={() => setActive(index)}
                  onClick={() => onSelect(entry.id)}
                  className={cn(GRID, 'h-full hover:bg-panel-2 focus-visible:-outline-offset-2',
                    selected === entry.id && 'bg-panel-3')}>
                  <Row entry={entry} />
                </button>
              ) : (
                <div className={GRID}><Row entry={entry} /></div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
