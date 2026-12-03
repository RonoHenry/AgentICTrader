'use client'
/**
 * Settings (frontend-suite Requirement 16): how the Console looks and reads for this trader, in this browser.
 *
 * - **Appearance:** the theme (System, the default; Dark, Light, Solarized Dark), the chart style (TradingView, Mono,
 *   Color) and the density (comfortable or compact).
 * - **Time:** event times in New York (the default), UTC, Nairobi (EAT) or this browser's zone. The trading date, the
 *   killzones and the charts stay on New York, where the candles and the trading day are made.
 * - **Compass:** whether the other sources show before the trader's call (Requirement 7.7).
 * - **The Console API:** its address, version and data root, read only.
 *
 * Every choice is kept in this browser's localStorage, read inside try/catch; without storage it holds for this page
 * and the defaults come back after (Requirement 16.5). Each control shows the choice it applied, never a re-read.
 */
import { type ReactNode, useEffect, useState } from 'react'

import { useMeta } from '@/api/queries'
import { CHART_STYLES, type ChartStyle, readStyle, saveStyle } from '@/charts/styles'
import { Panel } from '@/ds/Panel'
import { readOthersFirst, saveOthersFirst } from '@/features/compass/prefs'
import { readTheme, saveTheme, THEME_CHOICES, type ThemeChoice } from '@/features/shell/theme'
import { DENSITIES, type Density, readDensity, saveDensity } from '@/lib/density'
import { readPref, storageWorks, writePref } from '@/lib/prefs'
import {
  formatTime, formatTradingDate, setDisplayZone, tradingDate, ZONE_IDS, ZONE_KEY, type ZoneId, zoneLabel, zoneOf,
} from '@/lib/time'
import { useNow } from '@/lib/useNow'

const THEME_NAMES: Record<ThemeChoice, string> = { system: 'System', dark: 'Dark', light: 'Light', solarized: 'Solarized Dark' }
const DENSITY_NAMES: Record<Density, string> = { comfortable: 'Comfortable', compact: 'Compact' }

type ChoiceProps<T extends string> = {
  legend: string
  name: string
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  children?: ReactNode
}

function Choice<T extends string>({ legend, name, options, value, onChange, children }: ChoiceProps<T>) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-small font-semibold text-ink">{legend}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {options.map((o) => (
          <label key={o.value} className="inline-flex items-center gap-1.5 text-small text-ink">
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            {o.label}
          </label>
        ))}
      </div>
      {children}
    </fieldset>
  )
}

function Api() {
  const meta = useMeta()
  return (
    <Panel title="The Console API" answer={meta}>
      {(m) => (
        <dl className="grid gap-x-4 gap-y-1 text-small sm:grid-cols-[10rem_minmax(0,1fr)]">
          {([['Address', m.api_url], ['Version', m.version], ['Data root', m.data_root], ['Noculus', m.noculus_url],
             ['Writes accepted from', m.console_origins.join(', ')]] as const).map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-label uppercase text-ink-3">{k}</dt>
              <dd className="break-all font-num text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </Panel>
  )
}

export function Settings() {
  const [theme, setTheme] = useState<ThemeChoice>('system')
  const [style, setStyle] = useState<ChartStyle>('tv')
  const [zone, setZone] = useState<ZoneId>('ny')
  const [density, setDensity] = useState<Density>('comfortable')
  const [othersFirst, setOthersFirst] = useState(false)
  const [kept, setKept] = useState(true)
  const now = useNow(30_000)

  useEffect(() => {                                       // the saved choices, once mounted (the server renders defaults)
    setTheme(readTheme())
    setStyle(readStyle())
    setZone(readPref(ZONE_KEY, ZONE_IDS, 'ny'))
    setDensity(readDensity())
    setOthersFirst(readOthersFirst())
    setKept(storageWorks())
  }, [])

  const chooseZone = (z: ZoneId) => {
    setZone(z)
    setDisplayZone(z)
    writePref(ZONE_KEY, z)                                 // the shell renders every screen again in it
  }
  const zones = ZONE_IDS.map((id) => ({ value: id, label: zoneOf(id).name }))

  return (
    <div className="max-w-3xl space-y-3">
      <h1 className="text-heading font-semibold text-ink">Settings</h1>
      <p className="text-small text-ink-2">
        {kept
          ? 'Kept in this browser: another browser or a private window starts from the defaults.'
          : 'This browser keeps no settings (a private window, or storage blocked): each choice holds for this page, '
            + 'then the defaults come back.'}
      </p>

      <Panel title="Appearance">
        <div className="space-y-4">
          <Choice legend="Theme" name="theme" value={theme}
            options={THEME_CHOICES.map((t) => ({ value: t, label: THEME_NAMES[t] }))}
            onChange={(t) => { setTheme(t); saveTheme(t) }} />
          <Choice legend="Chart style" name="chart-style" value={style}
            options={CHART_STYLES.map((s) => ({ value: s.id, label: s.label }))}
            onChange={(s) => { setStyle(s); saveStyle(s) }} />
          <Choice legend="Density" name="density" value={density}
            options={DENSITIES.map((d) => ({ value: d, label: DENSITY_NAMES[d] }))}
            onChange={(d) => { setDensity(d); saveDensity(d) }}>
            <p className="text-label text-ink-3">Table rows of 32 px, or 26 px when compact.</p>
          </Choice>
        </div>
      </Panel>

      <Panel title="Time">
        <Choice legend="Show times in" name="zone" value={zone} options={zones} onChange={chooseZone}>
          <p className="text-label text-ink-3">
            The trading date, the killzones and the charts stay on New York: the candles and the trading day are made
            there.
          </p>
          {now && (
            <p className="font-num text-small text-ink-2">
              Now {formatTime(now.toISOString(), { seconds: false })} {zoneLabel()} · trading day{' '}
              {formatTradingDate(tradingDate(now))}
            </p>
          )}
        </Choice>
      </Panel>

      <Panel title="Compass">
        <div className="space-y-1">
          <label className="inline-flex items-center gap-1.5 text-small text-ink">
            <input type="checkbox" checked={othersFirst}
              onChange={(e) => { setOthersFirst(e.target.checked); saveOthersFirst(e.target.checked) }} />
            Show the other sources before my call
          </label>
          <p className="text-label text-ink-3">
            Off by default: AlgoMindDIS&apos;s and the language model&apos;s sides stay hidden until your call for the market
            is saved, so they can&apos;t anchor it. Both are unvalidated.
          </p>
        </div>
      </Panel>

      <Api />
    </div>
  )
}
