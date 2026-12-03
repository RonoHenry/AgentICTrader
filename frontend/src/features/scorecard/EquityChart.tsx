'use client'
/**
 * The demo account's equity (frontend-suite Requirement 12.2) on the Console's line chart: the equity solid, the
 * balance (closed trades only) dashed, and each closed trading day's last snapshot marked on the equity.
 */
import { useMemo } from 'react'

import { LineChart } from '@/charts/LineChart'
import { formatMoney } from '@/lib/format'

export type EquityPointView = { time: number; equity: number; balance: number }
export type EquityCloseView = { time: number; equity: number }

type Props = { points: EquityPointView[]; closes: EquityCloseView[]; label: string; describedBy?: string }

export function EquityChart({ points, closes, label, describedBy }: Props) {
  const series = useMemo(() => [
    { id: 'balance', tone: 'ink-3', dashed: true, width: 1 as const, points: points.map((p) => ({ time: p.time, value: p.balance })) },
    { id: 'equity', tone: 'ink', points: points.map((p) => ({ time: p.time, value: p.equity })),
      marks: closes.map((c) => ({ time: c.time, tone: 'agent' })) },
  ], [points, closes])
  return <LineChart series={series} label={label} describedBy={describedBy} format={formatMoney} />
}

export default EquityChart
