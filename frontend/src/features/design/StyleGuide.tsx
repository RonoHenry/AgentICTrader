'use client'
/**
 * The living style guide (frontend-suite Requirement 17.5): every token and primitive, in each of its states, in the
 * theme chosen at the top. It is served at /design by `next dev` only (app/design/page.dev.tsx; next.config.ts
 * leaves .dev.tsx pages out of every production build), so its made-up samples never ship (Requirement 2.2).
 */
import { type ReactNode, useRef, useState } from 'react'

import { CIBar } from '@/ds/CIBar'
import { DataTable } from '@/ds/DataTable'
import { DecisionTag } from '@/ds/DecisionTag'
import { Dialog } from '@/ds/Dialog'
import { Kbd } from '@/ds/Kbd'
import { Meter } from '@/ds/Meter'
import { Age, Money, Price, R } from '@/ds/numbers'
import { type Answer, Panel } from '@/ds/Panel'
import { Provenance } from '@/ds/Provenance'
import { SideTag } from '@/ds/SideTag'
import { STAGES, StateChip } from '@/ds/StateChip'
import { Tag } from '@/ds/Tag'
import { KINDS, Timeline } from '@/ds/Timeline'
import { ToastRegion } from '@/ds/Toast'
import { COLOUR_TOKENS, type Theme, THEMES } from '@/ds/tokens'
import { formatPct } from '@/lib/format'

export const SECTIONS = ['Colour', 'Type', 'Panel', 'Provenance', 'Side', 'Machine state', 'Bridge decision', 'Numbers',
  'Meter', 'Interval', 'Table', 'Timeline', 'Dialog', 'Tags and keys', 'Toasts'] as const

const THEME_NAMES: Record<Theme, string> = { dark: 'Dark', light: 'Light', solarized: 'Solarized Dark' }
const SOURCE = 'data/research/thesis_engine/live/status.json'
const AS_OF = '2026-12-01T14:02:11Z'

type Sample = { markets: number }
const envelope = (state: 'OK' | 'NO_DATA' | 'STALE' | 'UNREADABLE', extra: object = {}): Answer<Sample> => ({
  status: 'success',
  data: { state, as_of: AS_OF, source: SOURCE, age_s: 23, data: { markets: 8 }, error: null, ...extra },
})
const PANELS: [string, Answer<Sample>][] = [
  ['Loading', { status: 'pending' }],
  ['OK', envelope('OK')],
  ['No data', envelope('NO_DATA', { data: null, as_of: null, error: 'no status yet: start python -m thesis_engine live' })],
  ['Stale', envelope('STALE', { age_s: 1571853 })],
  ['Unreadable', envelope('UNREADABLE', { data: null, error: 'markets.0.state: Field required' })],
  ['Offline', { status: 'error', error: new Error('the Console API answered 403: HOST: not this machine') }],
]

type TradeRow = { id: string; market: string; side: string; r: number }
const TRADES: TradeRow[] = [
  { id: 't1', market: 'US500', side: 'LONG', r: 0.4 }, { id: 't2', market: 'XAUUSD', side: 'SHORT', r: -1 },
  { id: 't3', market: 'EURUSD', side: 'LONG', r: 2.15 },
]

function Section({ title, note, children }: { title: (typeof SECTIONS)[number]; note?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`guide-${title}`} className="space-y-3 border-t border-line pt-5">
      <h2 id={`guide-${title}`} className="text-heading font-semibold">{title}</h2>
      {note && <p className="max-w-prose text-small text-ink-2">{note}</p>}
      {children}
    </section>
  )
}

function KillSample() {
  const [open, setOpen] = useState(false)
  const cancel = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="rounded-ctl border border-crit bg-crit-soft px-3 py-1.5 font-semibold text-ink">■ Kill switch</button>
      <Dialog open={open} title="Kill switch" onClose={() => setOpen(false)} initialFocus={cancel}>
        <p className="mb-4 text-ink-2">The runner will close each own position at market and send nothing until Resume.</p>
        <div className="flex justify-end gap-2">
          <button type="button" ref={cancel} onClick={() => setOpen(false)}
            className="rounded-ctl border border-edge px-3 py-1.5">Cancel</button>
          <button type="button" onClick={() => setOpen(false)}
            className="rounded-ctl border border-crit bg-crit-soft px-3 py-1.5 font-semibold">■ Kill now</button>
        </div>
      </Dialog>
    </>
  )
}

export function StyleGuide() {
  const [theme, setTheme] = useState<Theme>('dark')
  const [toasts, setToasts] = useState([
    { id: 'a', tone: 'info' as const, text: 'XAUUSD is ARMED' },
    { id: 'b', tone: 'warn' as const, text: 'US500 REFUSED · IN_TRADE' },
    { id: 'c', tone: 'crit' as const, text: 'Halted by you at 14:02' },
  ])

  return (
    <div data-guide data-theme={theme} className="min-h-screen bg-ground p-6 font-ui text-body text-ink">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-figure font-semibold">Console style guide</h1>
          <p className="text-small text-ink-3">Samples are made up. This page exists in development only.</p>
        </div>
        <div className="flex gap-1" aria-label="Theme" role="group">
          {THEMES.map((t) => (
            <button key={t} type="button" aria-pressed={theme === t} onClick={() => setTheme(t)}
              className="rounded-ctl border border-edge px-3 py-1 aria-pressed:bg-panel-3 aria-pressed:font-semibold">
              {THEME_NAMES[t]}
            </button>
          ))}
        </div>
      </header>

      <div className="space-y-8">
        <Section title="Colour" note="Every text token reads at 4.5:1 and every interface token at 3:1 on every surface (tokens.test.ts).">
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {COLOUR_TOKENS.map((token) => (
              <li key={token} className="flex items-center gap-2 text-small">
                <span aria-hidden="true" className="h-6 w-6 rounded-ctl border border-line-2" style={{ background: `var(--${token})` }} />
                <span className="font-num">--{token}</span>
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Type" note="Inter for the interface, JetBrains Mono for numbers, Newsreader for the agent's voice.">
          <p className="text-figure font-semibold">24 · key figure <span className="font-num">+6.57R</span></p>
          <p className="text-heading">18 · screen title</p>
          <p className="text-title font-semibold">15 · panel title</p>
          <p className="text-body">13 · body, the base size</p>
          <p className="text-small text-ink-2">12 · secondary</p>
          <p className="text-label uppercase text-ink-3">11 · label</p>
          <p className="font-voice text-title text-ink-2">&ldquo;M1 CISD after the Asia-low sweep, inside the H1 FVG.&rdquo;</p>
        </Section>

        <Section title="Panel" note="A panel renders its answer's state itself: a screen can't forget one.">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {PANELS.map(([name, answer]) => (
              <Panel<Sample> key={name} title={`Markets · ${name}`} answer={answer} level={3} offlineAfterMs={Infinity}>
                {(data) => <p>{data.markets} markets</p>}
              </Panel>
            ))}
          </div>
        </Section>

        <Section title="Provenance" note="Hover or focus the chip: the source, when it was written in NY time, its age.">
          <div className="flex items-center gap-4">
            <Provenance source={SOURCE} asOf={AS_OF} />
            <Provenance source="data/live/te_bridge.json" asOf={AS_OF} stale />
          </div>
        </Section>

        <Section title="Side" note="Blue long, orange short, never green and red. A dashed outline marks an unvalidated source.">
          <div className="flex flex-wrap items-center gap-4">
            {['BULLISH', 'BEARISH', 'NONE', 'LONG', 'SHORT'].map((s) => <SideTag key={s} side={s} />)}
            <SideTag side="BEARISH" unvalidated /><Tag tone="warn">UNVALIDATED</Tag>
          </div>
        </Section>

        <Section title="Machine state">
          <div className="flex flex-wrap gap-3">{STAGES.map((s) => <StateChip key={s} state={s} />)}</div>
        </Section>

        <Section title="Bridge decision">
          <div className="flex flex-wrap gap-3">
            <DecisionTag event="SENT" /><DecisionTag event="REFUSED" reason="IN_TRADE" /><DecisionTag event="REFUSED" reason="PAUSED" />
            <DecisionTag event="MISSED" reason="STALE" /><DecisionTag event="CLOSED" /><DecisionTag event="CLOSE_FAILED" reason="BROKER_ERROR" />
          </div>
        </Section>

        <Section title="Numbers" note="R is signed with two decimals; prices at their instrument's digits; a missing value is a dash.">
          <dl className="grid max-w-md grid-cols-2 gap-y-1">
            <dt className="text-ink-2">A win</dt><dd><R value={2.1} /></dd>
            <dt className="text-ink-2">A loss</dt><dd><R value={-1} /></dd>
            <dt className="text-ink-2">No result</dt><dd><R value={null} /></dd>
            <dt className="text-ink-2">Gold</dt><dd><Price value={2712.4} digits={2} /></dd>
            <dt className="text-ink-2">Euro</dt><dd><Price value={1.04123} digits={5} /></dd>
            <dt className="text-ink-2">Equity</dt><dd><Money value={10041.2} /></dd>
            <dt className="text-ink-2">Age</dt><dd><Age asOf={AS_OF} now={new Date('2026-12-01T14:02:34Z')} /></dd>
          </dl>
        </Section>

        <Section title="Meter">
          <div className="grid max-w-md gap-3">
            <Meter label="Daily drawdown" value={0.6} limit={3} format={(v) => `${v.toFixed(1)}%`} />
            <Meter label="Weekly drawdown" value={4.2} limit={6} format={(v) => `${v.toFixed(1)}%`} />
            <Meter label="Weekly drawdown (near)" value={5.1} limit={6} format={(v) => `${v.toFixed(1)}%`} />
            <Meter label="Open trades" value={3} limit={3} format={String} />
          </div>
        </Section>

        <Section title="Interval" note="An interval crossing a null is no better than it. Under the minimum n no number is shown.">
          <div className="grid max-w-lg gap-4">
            <CIBar label="Spans" estimate={0.54} low={0.35} high={0.72} n={28} minN={20} domain={[0, 1]} format={formatPct}
              nulls={[{ label: 'coin', at: 0.5 }, { label: 'break-even', band: [0.57, 0.6] }]} />
            <CIBar label="Above" estimate={0.68} low={0.61} high={0.75} n={140} minN={20} domain={[0, 1]} format={formatPct}
              nulls={[{ label: 'coin', at: 0.5 }]} />
            <CIBar label="Below" estimate={0.31} low={0.22} high={0.4} n={90} minN={20} domain={[0, 1]} format={formatPct}
              nulls={[{ label: 'coin', at: 0.5 }]} />
            <CIBar label="Too few" estimate={0.7} low={0.4} high={0.9} n={12} minN={20} domain={[0, 1]} format={formatPct}
              nulls={[{ label: 'coin', at: 0.5 }]} />
          </div>
        </Section>

        <Section title="Table" note="Sort by a header; walk the rows with ↑ ↓ Home End; Enter opens one.">
          <div className="max-w-xl rounded-panel border border-line bg-panel">
            <DataTable<TradeRow> label="Sample trades" rows={TRADES} rowKey={(r) => r.id} columns={[
              { key: 'market', header: 'Market', cell: (r) => <span className="font-num">{r.market}</span>, sort: (r) => r.market },
              { key: 'side', header: 'Side', cell: (r) => <SideTag side={r.side} /> },
              { key: 'r', header: 'Result', cell: (r) => <R value={r.r} />, sort: (r) => r.r, align: 'right' },
            ]} />
          </div>
        </Section>

        <Section title="Timeline">
          <div className="max-w-3xl rounded-panel border border-line bg-panel">
            <Timeline label="Sample journal" selected="k1" onSelect={() => {}}
              entries={(Object.keys(KINDS) as (keyof typeof KINDS)[]).map((kind, i) => ({
                id: `k${i}`, at: `2026-12-01T14:0${i}:00Z`, kind, market: i % 3 ? 'XAUUSD' : null,
                title: `${KINDS[kind].label} entry`, detail: kind === 'transition' ? 'AT_LEVEL → ARMED: M1 CISD after the sweep' : null,
              }))} />
          </div>
        </Section>

        <Section title="Dialog" note="Cancel takes the focus first; Kill now needs its own press.">
          <KillSample />
        </Section>

        <Section title="Tags and keys">
          <div className="flex flex-wrap items-center gap-3">
            <Tag tone="warn">UNVALIDATED</Tag><Tag tone="crit">DIVERGED</Tag><Tag tone="agent">PENDING</Tag>
            <Tag>SNAPSHOT</Tag><Tag>MARKET CLOSED</Tag><Tag tone="crit">HALTED</Tag>
            <span className="text-small text-ink-2">Keys: <Kbd>1</Kbd>–<Kbd>9</Kbd> screens, <Kbd>/</Kbd> filter, <Kbd>?</Kbd> help, <Kbd>Esc</Kbd> close</span>
          </div>
        </Section>

        <Section title="Toasts" note="The usual is said politely; a halt or a kill result at once.">
          <ToastRegion inline toasts={toasts} onDismiss={(id) => setToasts((all) => all.filter((t) => t.id !== id))} />
        </Section>
      </div>
    </div>
  )
}
