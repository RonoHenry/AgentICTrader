/**
 * Each part against its null (frontend-suite Requirements 12.1, 12.4, 12.5, 2.3, 2.4): one row per part in the API's
 * order, the estimate as a CIBar against every null that has a number, and nothing ranked or weighted.
 *
 * - **Below the minimum** there is no number: "n too small (n of minimum)" and the nulls it will be read against.
 * - **A null measured on too small a sample** (the drift, the paper copy) is said the same way, not drawn.
 * - **The learning loop** stays off until a part clears every null; even then the Console doesn't turn it on.
 */
import { useId } from 'react'

import type { ScoreNull, ScoreRow } from '@/api/client'
import { CIBar, type Null, relation } from '@/ds/CIBar'
import { Tag } from '@/ds/Tag'
import { formatPct, formatR } from '@/lib/format'

/** The nulls' names on the screen: "0R" reads "flat 0.00R", the rest as the API names them. */
const SAID: Record<string, string> = { '0R': 'flat' }

const formatOf = (row: ScoreRow) => (row.measure === 'hit rate' ? (v: number) => formatPct(v) : formatR)

/** The nulls with a number, as the CIBar draws them. */
export function drawnNulls(row: ScoreRow): Null[] {
  return row.nulls.flatMap((n): Null[] => {
    const label = SAID[n.label] ?? n.label
    if (n.low !== null && n.low !== undefined && n.high !== null && n.high !== undefined && (n.value === null || n.value === undefined)) {
      return [{ label, band: [n.low, n.high] as const }]
    }
    return n.value !== null && n.value !== undefined ? [{ label, at: n.value }] : []
  })
}

/** The nulls measured on a sample still too small to be a number. */
function unmeasured(row: ScoreRow): ScoreNull[] {
  return row.nulls.filter((n) => (n.value === null || n.value === undefined) && n.low == null && n.n !== null && n.n !== undefined)
}

/** A part that clears every null it has: its interval wholly above each. */
export function clears(row: ScoreRow): boolean {
  const nulls = drawnNulls(row)
  return row.value != null && row.low != null && row.high != null && nulls.length > 0
    && nulls.every((n) => relation(row.low!, row.high!, n) === 'above')
}

function domainOf(row: ScoreRow, nulls: Null[]): readonly [number, number] {
  if (row.measure === 'hit rate') return [0, 1]
  const far = Math.max(0.5, ...[row.low, row.high].map((v) => Math.abs(v ?? 0)),
                       ...nulls.map((n) => Math.abs(n.at ?? 0)))
  return [-far * 1.2, far * 1.2]
}

function Row({ row }: { row: ScoreRow }) {
  const id = useId()
  const format = formatOf(row)
  const nulls = drawnNulls(row)
  const nullText = (n: Null) => `${n.label} ${n.band ? `${format(n.band[0]).replace(/[^\d.−+-]+$/, '')}–${format(n.band[1])}`
    : format(n.at ?? 0)}`
  const extra = (row.note ?? '').split('; ').filter((part) => part && !part.startsWith('n too small'))
  const shown = row.value != null && row.low != null && row.high != null
  return (
    <li aria-labelledby={id} data-part={row.part}
      className="grid gap-x-4 gap-y-1 border-b border-line py-3 last:border-b-0 md:grid-cols-[15rem_6rem_minmax(0,1fr)]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span id={id} className="font-semibold text-ink">{row.label}</span>
          {row.unvalidated && <Tag tone="warn">UNVALIDATED</Tag>}
        </div>
        <div className="truncate font-num text-label text-ink-3" title={row.source}>{row.source}</div>
      </div>
      <div className="text-small text-ink-2">{row.measure}</div>
      <div className="min-w-0 space-y-1">
        {shown ? (
          <CIBar label={row.label} estimate={row.value!} low={row.low!} high={row.high!} n={row.n} minN={row.minimum}
            nulls={nulls} domain={domainOf(row, nulls)} format={format} />
        ) : (
          <>
            {row.state === 'OK'
              ? <p className="text-small text-ink-2">n too small ({row.n} of {row.minimum})</p>
              : <p className="text-small text-ink-2">{row.note}</p>}
            {nulls.length > 0 && <p className="text-small text-ink-3">against {nulls.map(nullText).join(', ')}</p>}
          </>
        )}
        {unmeasured(row).map((n) => (
          <p key={n.label} className="text-small text-ink-3">{SAID[n.label] ?? n.label}: n too small ({n.n} of {row.minimum})</p>
        ))}
        {row.state === 'OK' && extra.map((part) => <p key={part} className="text-small text-ink-3">{part}</p>)}
      </div>
    </li>
  )
}

export function Parts({ rows }: { rows: ScoreRow[] }) {
  const above = rows.filter(clears)
  return (
    <div className="space-y-3">
      <ul aria-label="Each part against its null">
        {rows.map((row) => <Row key={row.part} row={row} />)}
      </ul>
      <p data-testid="learning" className="text-small text-ink-2">
        {above.length
          ? `Above every null: ${above.map((r) => r.label).join(', ')}. The learning loop stays off until you turn it on.`
          : 'The learning loop is off: no part beats its null yet.'}
      </p>
    </div>
  )
}
