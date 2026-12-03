'use client'
/**
 * The table (frontend-suite design.md "Primitives"): a caption for its name, a sticky header whose sortable columns
 * are buttons (with aria-sort), and rows the keyboard walks (↑ ↓ Home End, Enter to open). Past `virtualAbove`
 * rows only the rows in view are rendered (Requirements 11.6, 19.4); the table still counts them all.
 */
import { observeElementRect, useVirtualizer } from '@tanstack/react-virtual'
import { type KeyboardEvent, type ReactNode, useMemo, useRef, useState } from 'react'

import { useRowHeight } from '@/lib/density'
import { cn } from '@/lib/utils'

export type Column<T> = {
  key: string
  header: string
  cell: (row: T) => ReactNode
  sort?: (row: T) => number | string
  align?: 'left' | 'right'
}

type Sort = { key: string; dir: 'ascending' | 'descending' } | null

type Props<T> = {
  label: string
  columns: Column<T>[]
  rows: T[]
  rowKey: (row: T) => string
  empty?: ReactNode
  loading?: boolean
  onActivate?: (row: T) => void
  /** The scroll height once the table is virtualised. */
  height?: number
  virtualAbove?: number
  rowHeight?: number
}

export function DataTable<T>({ label, columns, rows, rowKey, empty = 'Nothing yet.', loading = false, onActivate,
  height = 480, virtualAbove = 500, rowHeight: given }: Props<T>) {
  const density = useRowHeight(32, 26)                     // comfortable 32 px, compact 26 px (Requirement 16.3)
  const rowHeight = given ?? density
  const [sort, setSort] = useState<Sort>(null)
  const [active, setActive] = useState(0)
  const scroll = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLTableSectionElement>(null)

  const sorted = useMemo(() => {
    const column = columns.find((c) => c.key === sort?.key)
    if (!sort || !column?.sort) return rows
    const key = column.sort
    const out = [...rows].sort((a, b) => {
      const [x, y] = [key(a), key(b)]
      return x < y ? -1 : x > y ? 1 : 0
    })
    return sort.dir === 'ascending' ? out : out.reverse()
  }, [rows, columns, sort])

  const virtual = sorted.length > virtualAbove
  const virtualizer = useVirtualizer({
    count: virtual ? sorted.length : 0,
    getScrollElement: () => scroll.current,
    estimateSize: () => rowHeight,
    overscan: 8,
    initialRect: { width: 0, height },
    // A box not laid out yet (a hidden tab, jsdom) measures 0 high: count it as its height until it is.
    observeElementRect: (instance, report) =>
      observeElementRect(instance, (rect) => report(rect.height > 0 ? rect : { width: rect.width, height })),
  })
  const items = virtual ? virtualizer.getVirtualItems() : sorted.map((_, index) => ({ index, start: 0, end: 0 }))
  const padTop = virtual ? (items[0]?.start ?? 0) : 0
  const padBottom = virtual ? virtualizer.getTotalSize() - (items.at(-1)?.end ?? 0) : 0

  const focusRow = (index: number) => {
    const i = Math.max(0, Math.min(sorted.length - 1, index))
    setActive(i)
    const find = () => body.current?.querySelector<HTMLElement>(`[data-index="${i}"]`)
    const row = find()
    if (row) row.focus()
    else if (virtual) {
      virtualizer.scrollToIndex(i)
      requestAnimationFrame(() => find()?.focus())
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTableSectionElement>) => {
    const moves: Record<string, number> = { ArrowDown: active + 1, ArrowUp: active - 1, Home: 0, End: sorted.length - 1 }
    if (event.key in moves) {
      event.preventDefault()
      focusRow(moves[event.key])
    } else if ((event.key === 'Enter' || event.key === ' ') && sorted[active]) {
      event.preventDefault()
      onActivate?.(sorted[active])
    }
  }

  const toggle = (key: string) => setSort((s) =>
    s?.key === key ? { key, dir: s.dir === 'ascending' ? 'descending' : 'ascending' } : { key, dir: 'ascending' })

  return (
    <div ref={scroll} className="overflow-auto" style={virtual ? { maxHeight: height } : undefined}>
      <table aria-rowcount={sorted.length + 1} aria-busy={loading ? true : undefined}
        className="w-full border-collapse text-body">
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr aria-rowindex={1}>
            {columns.map((c) => (
              <th key={c.key} scope="col"
                aria-sort={c.sort ? (sort?.key === c.key ? sort.dir : 'none') : undefined}
                className={cn('sticky top-0 z-10 border-b border-line bg-panel px-2 py-[var(--row-y)] text-label font-semibold uppercase text-ink-3',
                  c.align === 'right' ? 'text-right' : 'text-left')}>
                {c.sort ? (
                  <button type="button" onClick={() => toggle(c.key)}
                    className="inline-flex items-center gap-1 rounded-ctl uppercase hover:text-ink">
                    {c.header}
                    <span aria-hidden="true">{sort?.key === c.key ? (sort.dir === 'ascending' ? '▲' : '▼') : '↕'}</span>
                  </button>
                ) : c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody ref={body} onKeyDown={onKeyDown}>
          {loading && [0, 1, 2].map((i) => (
            <tr key={`skeleton-${i}`} aria-hidden="true">
              <td colSpan={columns.length} className="px-2 py-2"><div className="h-3 animate-pulse rounded bg-panel-3" /></td>
            </tr>
          ))}
          {!loading && sorted.length === 0 && (
            <tr><td colSpan={columns.length} className="px-2 py-3 text-ink-3">{empty}</td></tr>
          )}
          {!loading && padTop > 0 && <tr aria-hidden="true"><td colSpan={columns.length} style={{ height: padTop }} /></tr>}
          {!loading && items.map(({ index }) => {
            const row = sorted[index]
            return (
              <tr key={rowKey(row)} data-index={index} aria-rowindex={index + 2} tabIndex={index === active ? 0 : -1}
                onFocus={() => setActive(index)} onClick={onActivate ? () => onActivate(row) : undefined}
                style={virtual ? { height: rowHeight } : undefined}
                className={cn('border-b border-line hover:bg-panel-2 focus-visible:bg-panel-3 focus-visible:-outline-offset-2',
                  onActivate && 'cursor-pointer')}>
                {columns.map((c) => (
                  <td key={c.key} className={cn('px-2 py-[var(--row-y)]', c.align === 'right' && 'text-right')}>{c.cell(row)}</td>
                ))}
              </tr>
            )
          })}
          {!loading && padBottom > 0 && <tr aria-hidden="true"><td colSpan={columns.length} style={{ height: padBottom }} /></tr>}
        </tbody>
      </table>
    </div>
  )
}
