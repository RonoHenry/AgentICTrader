'use client'
/**
 * The chart's styles (frontend-suite Requirement 6.7), as in the mock: TradingView (the default: white, bullish
 * #089981, bearish black), Mono and Color. TradingView scopes the chart to `[data-chart="tv"]` (tokens.css), so it
 * holds under every app theme; Mono and Color take the theme's own surfaces. Kept in this browser's localStorage, under
 * the mock's key.
 */
import { useEffect, useState } from 'react'

import { onPref, readPref, writePref } from '@/lib/prefs'

export type ChartStyle = 'tv' | 'mono' | 'color'
export const CHART_STYLES: readonly { id: ChartStyle; label: string }[] = [
  { id: 'tv', label: 'TradingView' }, { id: 'mono', label: 'Mono' }, { id: 'color', label: 'Color' },
]
export const STYLE_KEY = 'ait-chart-style'

/** The tokens a style draws candles with: the candle tokens, or the theme's long and short. */
export function candleTokens(style: ChartStyle): { up: string; down: string; upBorder: string; downBorder: string } {
  return style === 'color'
    ? { up: 'long', down: 'short', upBorder: 'long', downBorder: 'short' }
    : { up: 'c-up', down: 'c-dn', upBorder: 'c-up-b', downBorder: 'c-dn-b' }
}

/** The attribute the chart's box carries: TradingView's own palette, whatever the app's theme. */
export function chartScope(style: ChartStyle): Record<string, string> {
  return style === 'tv' ? { 'data-chart': 'tv' } : {}
}

export function readStyle(): ChartStyle {
  return readPref(STYLE_KEY, CHART_STYLES.map((s) => s.id), 'tv')
}

export function saveStyle(style: ChartStyle): void {
  writePref(STYLE_KEY, style)
}

export function useChartStyle(): [ChartStyle, (style: ChartStyle) => void] {
  const [style, setStyle] = useState<ChartStyle>('tv')
  useEffect(() => {
    const read = () => setStyle(readStyle())
    read()
    return onPref(STYLE_KEY, read)
  }, [])
  const choose = (next: ChartStyle) => {
    setStyle(next)
    saveStyle(next)
  }
  return [style, choose]
}
