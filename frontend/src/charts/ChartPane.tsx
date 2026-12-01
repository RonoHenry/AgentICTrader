'use client'
/**
 * The chart (frontend-suite Requirements 6.1-6.3, 6.7, 19.3): Lightweight Charts 4.2.0, the version Noculus pins.
 *
 * - **The candles.** The closed ones are candles. The forming one is drawn hollow and marked "forming"; no layer
 *   receives it.
 * - **The layers.** Markers and price lines go on the series. Segments and boxes are drawn by a series primitive kept
 *   in step with the scales, as Noculus draws its sessions.
 * - **The colours** are the style's tokens, read from the chart's box: the TradingView style scopes its own palette,
 *   so it holds under every app theme.
 * - **Its render time** (data set to drawn) is written to `data-render-ms`, so the 300 ms bar can be checked.
 */
import {
  type CandlestickData, ColorType, createChart, CrosshairMode, type IChartApi, type IPriceLine, type ISeriesApi,
  type ISeriesPrimitive, LineStyle, type Logical, type SeriesAttachedParameter, type SeriesMarker, type Time,
  type UTCTimestamp,
} from 'lightweight-charts'
import { useEffect, useRef, useState } from 'react'

import { formatPrice } from '@/lib/format'

import type { Box, Candle, LayerOutput, Segment, Style, Tone } from './layers/types'
import { candleTokens, type ChartStyle, chartScope } from './styles'
import { formatWall } from './wall'

type Props = {
  bars: Candle[]
  forming: Candle | null
  layers: LayerOutput
  style: ChartStyle
  digits: number
  tf: string
  focusAt: number | null
  onCrosshair: (time: number | null) => void
  label: string
  describedBy?: string
}

type Target = { useMediaCoordinateSpace: (draw: (scope: { context: CanvasRenderingContext2D;
  mediaSize: { width: number; height: number } }) => void) => void }

const DASH: Record<Style, number[]> = { solid: [], dashed: [6, 4], dotted: [2, 3] }
const LINE: Record<Style, LineStyle> = { solid: LineStyle.Solid, dashed: LineStyle.Dashed, dotted: LineStyle.Dotted }

/** The boxes (under the candles) and the segments (over them), on the chart's own scales. */
class Overlay implements ISeriesPrimitive<Time> {
  boxes: Box[] = []
  segments: Segment[] = []
  times: number[] = []
  span = 60
  color: (tone: Tone) => string = () => '#888'
  private chart: IChartApi | null = null
  private series: ISeriesApi<'Candlestick'> | null = null
  private request: (() => void) | null = null

  attached({ chart, series, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.chart = chart
    this.series = series as ISeriesApi<'Candlestick'>
    this.request = requestUpdate
  }

  detached() { this.chart = null; this.series = null; this.request = null }

  update() { this.request?.() }

  /** A wall second as a logical index: between bars by its share of the bar, past the last by bar lengths. */
  private x(t: number): number | null {
    const ts = this.times
    if (!this.chart || !ts.length) return null
    let lo = 0
    let hi = ts.length - 1
    if (t < ts[0]) return this.chart.timeScale().logicalToCoordinate(((t - ts[0]) / this.span) as Logical)
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (ts[mid] <= t) lo = mid
      else hi = mid - 1
    }
    const next = lo + 1 < ts.length ? ts[lo + 1] : ts[lo] + this.span
    const logical = lo + (t - ts[lo]) / Math.max(1, next - ts[lo])
    return this.chart.timeScale().logicalToCoordinate(logical as Logical)
  }

  private paint(ctx: CanvasRenderingContext2D, size: { width: number; height: number }, what: 'boxes' | 'segments') {
    if (!this.series) return
    ctx.save()
    ctx.font = '600 10px ui-monospace, monospace'
    if (what === 'boxes') {
      for (const b of this.boxes) {
        const x0 = this.x(b.from)
        const x1 = this.x(b.to)
        if (x0 === null || x1 === null || x1 < 0 || x0 > size.width) continue
        const y0 = b.high === null ? 0 : this.series.priceToCoordinate(b.high) ?? 0
        const y1 = b.low === null ? size.height : this.series.priceToCoordinate(b.low) ?? size.height
        ctx.globalAlpha = b.tone === 'kz' ? 1 : 0.07
        ctx.fillStyle = this.color(b.tone)
        ctx.fillRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0))
        if (b.label && b.tone === 'kz') {
          ctx.globalAlpha = 0.7
          ctx.fillStyle = this.color('ink-3')
          ctx.fillText(b.label, x0 + 3, 12)
        }
      }
    } else {
      for (const s of this.segments) {
        const x0 = this.x(s.from)
        const x1 = this.x(s.to)
        const y = this.series.priceToCoordinate(s.price)
        if (x0 === null || x1 === null || y === null || x1 < 0 || x0 > size.width) continue
        ctx.globalAlpha = 1
        ctx.strokeStyle = this.color(s.tone)
        ctx.lineWidth = 1
        ctx.setLineDash(DASH[s.style])
        ctx.beginPath()
        ctx.moveTo(Math.max(0, x0), y)
        ctx.lineTo(Math.min(size.width, x1), y)
        ctx.stroke()
        if (s.label) {
          ctx.fillStyle = this.color(s.tone)
          ctx.fillText(s.label, Math.max(2, x0) + 3, y - 3)
        }
      }
    }
    ctx.restore()
  }

  paneViews() {
    const view = (what: 'boxes' | 'segments', zOrder: 'bottom' | 'top') => ({
      zOrder: () => zOrder,
      renderer: () => ({
        draw: (target: Target) => target.useMediaCoordinateSpace(({ context, mediaSize }) => this.paint(context, mediaSize, what)),
      }),
    })
    return [view('boxes', 'bottom'), view('segments', 'top')]
  }
}

const SPAN: Record<string, number> = { M1: 60, M5: 300, M15: 900, H1: 3600, H4: 14_400, D1: 86_400, W1: 604_800, MN: 2_678_400 }

export function ChartPane({ bars, forming, layers, style, digits, tf, focusAt, onCrosshair, label, describedBy }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const chart = useRef<IChartApi | null>(null)
  const series = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const overlay = useRef<Overlay | null>(null)
  const lines = useRef<IPriceLine[]>([])
  const crosshair = useRef(onCrosshair)
  crosshair.current = onCrosshair
  // A theme change repaints everything coloured: the chart, the candles, the markers, the lines, the overlay.
  const [theme, setTheme] = useState(0)
  useEffect(() => {
    const watch = new MutationObserver(() => setTheme((n) => n + 1))
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => watch.disconnect()
  }, [])

  const token = (name: string) => (box.current ? getComputedStyle(box.current).getPropertyValue(`--${name}`).trim() : '') || '#888'

  // The chart, once.
  useEffect(() => {
    if (!box.current) return
    const c = createChart(box.current, {
      autoSize: true,
      crosshair: { mode: CrosshairMode.Normal },
      timeScale: { timeVisible: true, secondsVisible: false },
      localization: { timeFormatter: (t: Time) => `${formatWall(Number(t))} NY` },
    })
    const s = c.addCandlestickSeries()
    const o = new Overlay()
    s.attachPrimitive(o)
    c.subscribeCrosshairMove((p) => crosshair.current(p.time === undefined ? null : Number(p.time)))
    chart.current = c
    series.current = s
    overlay.current = o
    return () => { c.remove(); chart.current = null; series.current = null; overlay.current = null }
  }, [])

  // The colours: the style's tokens, again when the app's theme changes.
  useEffect(() => {
    const apply = () => {
      const c = chart.current
      const s = series.current
      if (!c || !s) return
      const k = candleTokens(style)
      c.applyOptions({
        layout: { background: { type: ColorType.Solid, color: token('panel') }, textColor: token('ink-3'), fontSize: 11,
                  fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace' },
        grid: { vertLines: { color: token('grid') }, horzLines: { color: token('grid') } },
        rightPriceScale: { borderColor: token('line') },
        timeScale: { borderColor: token('line') },
      })
      s.applyOptions({ upColor: token(k.up), downColor: token(k.down), borderUpColor: token(k.upBorder),
                       borderDownColor: token(k.downBorder), wickUpColor: token(k.upBorder), wickDownColor: token(k.downBorder) })
      if (overlay.current) { overlay.current.color = (tone) => token(tone); overlay.current.update() }
    }
    apply()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [style, theme])

  // The bars and the layers.
  useEffect(() => {
    const s = series.current
    const o = overlay.current
    if (!s || !o || !box.current) return
    const started = performance.now()
    s.applyOptions({ priceFormat: { type: 'price', precision: digits, minMove: 10 ** -digits } })
    chart.current?.applyOptions({ localization: { priceFormatter: (p: number) => formatPrice(p, digits) } })
    const data: CandlestickData<Time>[] = bars.map((b) => ({ ...b, time: b.time as UTCTimestamp }))
    if (forming) {
      const ink = token('ink-3')
      data.push({ ...forming, time: forming.time as UTCTimestamp, color: 'rgba(0,0,0,0)', borderColor: ink, wickColor: ink })
    }
    s.setData(data)
    const markers: SeriesMarker<Time>[] = layers.markers.map((m) => ({
      time: m.time as UTCTimestamp, position: m.position, shape: m.shape, color: token(m.tone), text: m.text, id: m.id,
      size: m.focus ? 2 : 1,
    }))
    if (forming) markers.push({ time: forming.time as UTCTimestamp, position: 'aboveBar', shape: 'circle', color: token('ink-3'), text: 'forming' })
    s.setMarkers(markers)
    for (const line of lines.current) s.removePriceLine(line)
    lines.current = layers.lines.map((l) => s.createPriceLine({ price: l.price, color: token(l.tone), lineWidth: 1,
                                                                lineStyle: LINE[l.style], axisLabelVisible: true, title: l.title }))
    o.times = bars.map((b) => b.time)
    o.span = SPAN[tf] ?? 60
    o.boxes = layers.boxes
    o.segments = layers.segments
    o.color = (tone) => token(tone)
    o.update()
    const el = box.current
    requestAnimationFrame(() => { el.dataset.renderMs = (performance.now() - started).toFixed(1) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bars, forming, layers, digits, tf, style, theme])

  // Where it looks: the deep link's time in the middle, else the latest bar.
  useEffect(() => {
    const c = chart.current
    if (!c || !bars.length) return
    if (focusAt === null) { c.timeScale().scrollToRealTime(); return }
    let i = bars.findIndex((b) => b.time > focusAt) - 1
    if (i < 0) i = focusAt < bars[0].time ? 0 : bars.length - 1
    c.timeScale().setVisibleLogicalRange({ from: (i - 60) as Logical, to: (i + 60) as Logical })
  }, [focusAt, bars])

  return (
    // A figure, not an img: the chart holds the library's own interactive parts (axe: nested-interactive).
    <div ref={box} {...chartScope(style)} role="figure" aria-label={label} aria-describedby={describedBy}
      data-testid="chart" data-style={style} className="relative h-[560px] w-full overflow-hidden rounded-panel bg-panel" />
  )
}

export default ChartPane
