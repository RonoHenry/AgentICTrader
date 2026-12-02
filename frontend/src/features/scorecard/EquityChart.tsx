'use client'
/**
 * The demo account's equity (frontend-suite Requirement 12.2): Lightweight Charts 4.2.0, as Charts draws its candles.
 * The equity is the solid line, the balance (closed trades only) the dashed one, and each closed trading day's last
 * snapshot is marked on the equity. Times are New York wall seconds, the axis every chart in the Console reads.
 */
import { ColorType, createChart, type IChartApi, type ISeriesApi, LineStyle, type Time, type UTCTimestamp } from 'lightweight-charts'
import { useEffect, useRef, useState } from 'react'

import { formatWall } from '@/charts/wall'
import { formatMoney } from '@/lib/format'

export type EquityPointView = { time: number; equity: number; balance: number }
export type EquityCloseView = { time: number; equity: number }

type Props = { points: EquityPointView[]; closes: EquityCloseView[]; label: string; describedBy?: string }

export function EquityChart({ points, closes, label, describedBy }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const chart = useRef<IChartApi | null>(null)
  const equity = useRef<ISeriesApi<'Line'> | null>(null)
  const balance = useRef<ISeriesApi<'Line'> | null>(null)
  const [theme, setTheme] = useState(0)
  useEffect(() => {
    const watch = new MutationObserver(() => setTheme((n) => n + 1))
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => watch.disconnect()
  }, [])

  const token = (name: string) => (box.current ? getComputedStyle(box.current).getPropertyValue(`--${name}`).trim() : '') || '#888'

  useEffect(() => {
    if (!box.current) return
    const c = createChart(box.current, {
      autoSize: true,
      timeScale: { timeVisible: true, secondsVisible: false },
      localization: { timeFormatter: (t: Time) => `${formatWall(Number(t))} NY`, priceFormatter: (p: number) => formatMoney(p) },
    })
    balance.current = c.addLineSeries({ lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false,
                                        lastValueVisible: false })
    equity.current = c.addLineSeries({ lineWidth: 2, priceLineVisible: false })
    chart.current = c
    return () => { c.remove(); chart.current = null; equity.current = null; balance.current = null }
  }, [])

  useEffect(() => {
    const c = chart.current
    if (!c || !equity.current || !balance.current) return
    c.applyOptions({
      layout: { background: { type: ColorType.Solid, color: token('panel') }, textColor: token('ink-3'), fontSize: 11,
                fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace' },
      grid: { vertLines: { color: token('grid') }, horzLines: { color: token('grid') } },
      rightPriceScale: { borderColor: token('line') },
      timeScale: { borderColor: token('line') },
    })
    equity.current.applyOptions({ color: token('ink') })
    balance.current.applyOptions({ color: token('ink-3') })
    equity.current.setData(points.map((p) => ({ time: p.time as UTCTimestamp, value: p.equity })))
    balance.current.setData(points.map((p) => ({ time: p.time as UTCTimestamp, value: p.balance })))
    equity.current.setMarkers(closes.map((x) => ({ time: x.time as UTCTimestamp, position: 'inBar' as const,
                                                    shape: 'circle' as const, color: token('agent'), size: 0.5 })))
    c.timeScale().fitContent()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, closes, theme])

  return (
    // A figure, not an img: the chart holds the library's own interactive parts (axe: nested-interactive).
    <div ref={box} role="figure" aria-label={label} aria-describedby={describedBy}
      className="relative h-[260px] w-full overflow-hidden rounded-panel bg-panel" />
  )
}

export default EquityChart
