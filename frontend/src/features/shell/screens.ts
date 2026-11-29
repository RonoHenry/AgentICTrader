/**
 * The Console's nine screens (frontend-suite Requirement 1.1), in the order of the keys 1-9 (Requirement 1.4). A
 * screen that shows one market carries it in the URL, so a link or a reload opens the same market (Requirement 1.5).
 */
import {
  CandlestickChart, Compass, FlaskConical, Gauge, Hand, LayoutDashboard, type LucideIcon, Map as MapIcon, ScrollText,
  Settings,
} from 'lucide-react'

export type ScreenId = 'command' | 'charts' | 'compass' | 'map' | 'hands' | 'journal' | 'scorecard' | 'research' | 'settings'

export type Screen = {
  id: ScreenId
  label: string
  key: string
  icon: LucideIcon
  path: string
  market: boolean
  /** The frontend-suite task that builds it, and what it will show: what a screen not built yet says. */
  task: number
  shows: string
}

export const SCREENS: readonly Screen[] = [
  { id: 'command', label: 'Command', key: '1', icon: LayoutDashboard, path: '/', market: false, task: 477,
    shows: 'each market\'s machine state and why, the thesis it holds, the paper and broker trades side by side, the calendar and the alerts' },
  { id: 'charts', label: 'Charts', key: '2', icon: CandlestickChart, path: '/charts', market: true, task: 486,
    shows: 'the market\'s candles with the machine\'s marks, the thesis, your calls, the killzones and the broker\'s fills' },
  { id: 'compass', label: 'Compass', key: '3', icon: Compass, path: '/compass', market: false, task: 484,
    shows: 'your weekly calls (side, draw and protected level per market) and how past calls scored against a coin and break-even' },
  { id: 'map', label: 'Map', key: '4', icon: MapIcon, path: '/map', market: true, task: 487,
    shows: 'AlgoMindDIS\'s map for the market, marked unvalidated: its narrative, both branches, the draw and the protected level' },
  { id: 'hands', label: 'Hands', key: '5', icon: Hand, path: '/hands', market: false, task: 478,
    shows: 'the bridge\'s decisions, the broker\'s trades and the account against its limits' },
  { id: 'journal', label: 'Journal', key: '6', icon: ScrollText, path: '/journal', market: false, task: 480,
    shows: 'every decision in time order, with the chain from thesis to exit' },
  { id: 'scorecard', label: 'Scorecard', key: '7', icon: Gauge, path: '/scorecard', market: false, task: 489,
    shows: 'each part of the system against its null, the demo account and the road to real money' },
  { id: 'research', label: 'Research', key: '8', icon: FlaskConical, path: '/research', market: false, task: 491,
    shows: 'the backtest runs, their trades on the chart, and the hypotheses' },
  { id: 'settings', label: 'Settings', key: '9', icon: Settings, path: '/settings', market: false, task: 493,
    shows: 'the theme, the chart style, the time zone and the density' },
]

export function hrefFor(screen: Screen, market: string): string {
  return screen.market ? `${screen.path}/${encodeURIComponent(market)}` : screen.path
}

export function isOpen(screen: Screen, pathname: string): boolean {
  return screen.path === '/' ? pathname === '/' : pathname === screen.path || pathname.startsWith(`${screen.path}/`)
}

/** The market a URL names, on the screens that show one. */
export function marketIn(pathname: string): string | null {
  const found = /^\/(?:charts|map)\/([^/]+)/.exec(pathname)
  return found ? decodeURIComponent(found[1]) : null
}
