'use client'
/**
 * Lines over time (frontend-suite FE-D5: Lightweight Charts for every time series): the demo account's equity, a
 * backtest's equity in R. Times are New York wall seconds, the axis every chart in the Console reads; colours are
 * token names, read from the chart's box and read again when the theme changes.
 */
import { ColorType, createChart, type IChartApi, type ISeriesApi, LineStyle, type Time, type UTCTimestamp } from 'lightweight-charts'
import { useEffect, useRef, useState } from 'react'

import { formatWall } from './wall'

export type LinePoint = { time: number; value: number }
export type LineSeries = {
  id: string
  tone: string                          // a colour token: ink, ink-3, agent, long, short
  dashed?: boolean
  width?: 1 | 2
  points: LinePoint[]
  marks?: { time: number; tone: string }[]
}

type Props = { series: LineSeries[]; label: string; describedBy?: string; format: (value: number) => string; height?: number }

/** Times that rise: a point at the same second as the one before replaces it (Lightweight Charts needs rising times). */
export function rising(points: LinePoint[]): LinePoint[] {
  const out: LinePoint[] = []
  for (const p of points) {
    if (out.length && out[out.length - 1].time >= p.time) out[out.length - 1] = { time: out[out.length - 1].time, value: p.value }
    else out.push(p)
  }
  return out
}

export function LineChart({ series, label, describedBy, format, height = 260 }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const chart = useRef<IChartApi | null>(null)
  const drawn = useRef<ISeriesApi<'Line'>[]>([])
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
      localization: { timeFormatter: (t: Time) => `${formatWall(Number(t))} NY`, priceFormatter: (p: number) => format(p) },
    })
    chart.current = c
    return () => { c.remove(); chart.current = null; drawn.current = [] }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const c = chart.current
    if (!c) return
    c.applyOptions({
      layout: { background: { type: ColorType.Solid, color: token('panel') }, textColor: token('ink-3'), fontSize: 11,
                fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace' },
      grid: { vertLines: { color: token('grid') }, horzLines: { color: token('grid') } },
      rightPriceScale: { borderColor: token('line') },
      timeScale: { borderColor: token('line') },
    })
    for (const s of drawn.current) c.removeSeries(s)
    drawn.current = series.map((line, i) => {
      const s = c.addLineSeries({ color: token(line.tone), lineWidth: line.width ?? 2, priceLineVisible: false,
                                  lastValueVisible: i === series.length - 1,
                                  lineStyle: line.dashed ? LineStyle.Dashed : LineStyle.Solid })
      s.setData(rising(line.points).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })))
      if (line.marks?.length) {
        s.setMarkers(line.marks.map((m) => ({ time: m.time as UTCTimestamp, position: 'inBar' as const, shape: 'circle' as const,
                                              color: token(m.tone), size: 0.5 })))
      }
      return s
    })
    c.timeScale().fitContent()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, theme])

  return (
    // A figure, not an img: the chart holds the library's own interactive parts (axe: nested-interactive).
    <div ref={box} role="figure" aria-label={label} aria-describedby={describedBy} style={{ height }}
      className="relative w-full overflow-hidden rounded-panel bg-panel" />
  )
}

export default LineChart
