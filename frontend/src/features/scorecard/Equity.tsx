/**
 * The demo account (frontend-suite Requirement 12.2): its equity from the account's snapshots, each closed trading
 * day's close marked, said in one line and listed as a table (the chart's text alternative).
 *
 * A day's close is its last snapshot, and the table says that snapshot's New York time: a runner that stopped at noon
 * shows 12:00, not a close at 17:00 it never saw.
 */
import { useId, useMemo } from 'react'

import type { EquityCurve } from '@/api/client'
import { formatWall, wallSeconds } from '@/charts/wall'
import { tradingDate } from '@/lib/days'
import { formatMoney } from '@/lib/format'

import type { EquityPointView } from './EquityChart'
import { LazyEquityChart } from './LazyEquityChart'

/** The snapshots on the chart's axis: one point a second, the last kept (the chart needs times that rise). */
function onAxis(curve: EquityCurve): EquityPointView[] {
  const out: EquityPointView[] = []
  for (const p of curve.points) {
    const point = { time: wallSeconds(p.t), equity: p.equity, balance: p.balance }
    if (out.length && out[out.length - 1].time >= point.time) out[out.length - 1] = point
    else out.push(point)
  }
  return out
}

export function Equity({ curve }: { curve: EquityCurve }) {
  const id = useId()
  const points = useMemo(() => onAxis(curve), [curve])
  const closes = useMemo(() => curve.day_closes.map((c) => ({ time: wallSeconds(c.t), equity: c.equity })), [curve])
  if (curve.state !== 'OK' || !points.length) {
    return <p className="text-ink-2">{curve.note ?? 'no snapshots yet'}</p>
  }
  const first = points[0]
  const last = points[points.length - 1]
  const days = curve.day_closes.length
  const summary = `Equity ${formatMoney(last.equity)} at ${formatWall(last.time)} NY, from ${formatMoney(first.equity)} `
    + `at ${formatWall(first.time)} NY; ${days} closed ${days === 1 ? 'day' : 'days'}.`
  return (
    <div className="space-y-2">
      <LazyEquityChart points={points} closes={closes} label="Demo account equity" describedBy={id} />
      <p id={id} className="text-small text-ink-2">{summary}</p>
      <p className="text-label text-ink-3">The solid line is the equity, the dashed one the balance; a dot marks each day&apos;s close.</p>
      {days > 0 && (
        <table aria-label="Each day's close" className="w-full border-collapse text-small">
          <thead>
            <tr>{['Day', 'Last snapshot (NY)', 'Balance', 'Equity'].map((h) => (
              <th key={h} scope="col" className="border-b border-line px-2 py-1 text-left text-label uppercase text-ink-3">{h}</th>
            ))}</tr>
          </thead>
          <tbody>
            {[...curve.day_closes].reverse().map((c) => (
              <tr key={c.date} className="border-b border-line">
                <td className="px-2 py-1 font-num text-ink">{tradingDate(c.date)}</td>
                <td className="px-2 py-1 font-num text-ink-2">{formatWall(wallSeconds(c.t), { date: false }).slice(-5)}</td>
                <td className="px-2 py-1 font-num text-ink-2">{formatMoney(c.balance)}</td>
                <td className="px-2 py-1 font-num text-ink">{formatMoney(c.equity)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
