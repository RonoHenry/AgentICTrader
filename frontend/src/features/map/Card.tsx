/**
 * The card (frontend-suite Requirement 8.1): everything AlgoMindDIS read at one D1 close, as
 * `algomind_dis.view.ChartView.detail` gives it: the side with its draw and protected level, the scores by category
 * against the bar, the evidence both ways, both branches, each frame's structure, range and delivery, the arrays in
 * play, and the narrative in the voice face.
 */
import type { ReactNode } from 'react'

import type { DisDetail, DisEvidence } from '@/api/client'
import { SideTag } from '@/ds/SideTag'
import { formatPct, formatPrice } from '@/lib/format'
import { closeDate } from '@/lib/days'
import { cn } from '@/lib/utils'


const CATEGORIES: Record<string, string> = {
  STRUCTURE: 'Structure', LIQUIDITY: 'Liquidity', PREMIUM_DISCOUNT: 'Premium / discount', PD_ARRAY: 'PD arrays',
  DELIVERY: 'Delivery',
}
const FRAME_ORDER = ['MN1', 'W1', 'D1', 'H4', 'H1']
const yes = (v: boolean | null | undefined) => (v === null || v === undefined ? '—' : v ? 'yes' : 'no')
const score = (v: number | null | undefined) => (v === null || v === undefined ? '—' : v.toFixed(2))
const category = (c: string) => CATEGORIES[c] ?? c

function Label({ children }: { children: ReactNode }) {
  return <div className="text-label uppercase text-ink-3">{children}</div>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-small font-semibold text-ink">{title}</h3>
      {children}
    </section>
  )
}

const TH = 'border-b border-line px-2 py-1 text-left text-label uppercase text-ink-3'
const TD = 'px-2 py-1'

function Table({ label, head, children }: { label: string; head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table aria-label={label} className="w-full border-collapse text-small">
        <thead><tr>{head.map((h) => <th key={h} scope="col" className={TH}>{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

function Evidence({ label, items }: { label: string; items: DisEvidence[] }) {
  return (
    <div className="min-w-0 flex-1">
      <Label>{label} ({items.length})</Label>
      {items.length ? (
        <ul aria-label={label} className="mt-1 space-y-1">
          {items.map((e, i) => (
            <li key={i} className="text-small">
              <span className="font-num text-ink-3">{e.tf} · {category(e.category)} · {e.significance.toFixed(2)}</span>
              <span className="block text-ink">{e.text}</span>
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 text-small text-ink-2">none counted</p>}
    </div>
  )
}

export function Card({ d, digits }: { d: DisDetail; digits: number }) {
  const price = (v: number | null | undefined) => formatPrice(v, digits)
  const frames = Object.entries(d.frames).sort(([a], [b]) => {
    const rank = (tf: string) => (FRAME_ORDER.includes(tf) ? FRAME_ORDER.indexOf(tf) : FRAME_ORDER.length)
    return rank(a) - rank(b)
  })
  const cats = [...Object.keys(CATEGORIES).filter((c) => c in d.categories),
                ...Object.keys(d.categories).filter((c) => !(c in CATEGORIES))]
  const bullish = d.evidence.filter((e) => e.direction === 'BULLISH')
  const bearish = d.evidence.filter((e) => e.direction === 'BEARISH')
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <div data-testid="dis-side">
          <Label>State and side</Label>
          <div className="mt-0.5 flex flex-wrap items-center gap-2">
            {d.state !== d.side && <span className="font-num font-semibold text-ink">{d.state}</span>}
            {d.side && <SideTag side={d.side} unvalidated />}
          </div>
        </div>
        <div data-testid="dis-draw">
          <Label>Draw</Label>
          <div className="mt-0.5 font-num text-title text-ink">{price(d.draw)}</div>
          {d.draw_text && <div className="text-small text-ink-2">{d.draw_text}</div>}
        </div>
        <div data-testid="dis-protected">
          <Label>Protected</Label>
          <div className="mt-0.5 font-num text-title text-ink">{price(d.protected)}</div>
        </div>
      </div>
      <p data-testid="dis-since" className="text-small text-ink-2">
        {d.since !== null && d.since !== undefined
          ? `since ${closeDate(d.since)}, ${d.closes} closes`
          : 'no side held'}
        {' · '}{d.time ?? '—'}
        {' · ADR '}{price(d.volatility.adr)}
        {d.volatility.ratio !== null && d.volatility.ratio !== undefined && `, the day ${d.volatility.ratio.toFixed(2)}× it`}
        {d.volatility.phase && `, ${d.volatility.phase}`}
      </p>

      <p data-testid="dis-narrative" className="whitespace-pre-line font-voice text-title leading-relaxed text-ink">{d.narrative}</p>

      <Section title="Scores">
        <Table label="Scores" head={['Category', 'Weight', 'Bullish', 'Bearish']}>
          {cats.map((c) => (
            <tr key={c} className="border-b border-line">
              <th scope="row" className={cn(TD, 'text-left font-normal text-ink')}>{category(c)}</th>
              <td className={cn(TD, 'font-num text-ink-2')}>{formatPct(d.weights[c])}</td>
              <td className={cn(TD, 'font-num text-ink')}>{score(d.categories[c][0])}</td>
              <td className={cn(TD, 'font-num text-ink')}>{score(d.categories[c][1])}</td>
            </tr>
          ))}
          <tr className="border-b border-line font-semibold">
            <th scope="row" className={cn(TD, 'text-left text-ink')}>Weighted</th><td className={TD} />
            <td className={cn(TD, 'font-num text-ink')}>{score(d.bullish)}</td>
            <td className={cn(TD, 'font-num text-ink')}>{score(d.bearish)}</td>
          </tr>
          <tr>
            <th scope="row" className={cn(TD, 'text-left font-normal text-ink-2')}>Higher frames</th><td className={TD} />
            <td className={cn(TD, 'font-num text-ink-2')}>{score(d.htf[0])}</td>
            <td className={cn(TD, 'font-num text-ink-2')}>{score(d.htf[1])}</td>
          </tr>
        </Table>
        <p className="text-small text-ink-2">
          A side establishes at {d.bar.score.toFixed(2)} with a lead of {d.bar.lead.toFixed(2)}; challenged when the other
          side leads by {d.bar.challenge.toFixed(2)}.
        </p>
      </Section>

      <Section title="Evidence, both ways">
        <div className="flex flex-col gap-4 sm:flex-row">
          <Evidence label="Evidence for bullish" items={bullish} />
          <Evidence label="Evidence for bearish" items={bearish} />
        </div>
      </Section>

      <Section title="Both branches: the best objectives each way">
        <div className="flex flex-col gap-4 sm:flex-row">
          {(['BULLISH', 'BEARISH'] as const).map((side) => {
            const label = side === 'BULLISH' ? 'Bullish branch' : 'Bearish branch'
            const items = d.objectives[side] ?? []
            return (
              <div key={side} className="min-w-0 flex-1">
                <Label>{label}</Label>
                {items.length ? (
                  <ul aria-label={label} className="mt-1 space-y-1">
                    {items.map((o, i) => (
                      <li key={i} className="text-small">
                        <span className="block text-ink">{o.text}</span>
                        <span className="font-num text-ink-3">
                          {o.tf} {o.kind} {price(o.price)} · {o.status.toLowerCase()} · {o.significance.toFixed(2)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-1 text-small text-ink-2">none</p>}
              </div>
            )
          })}
        </div>
      </Section>

      <Section title="Frames">
        <Table label="Frames" head={['Frame', 'Structure', 'Delivery', 'Range', 'Zone', 'Position', 'Range state']}>
          {frames.map(([tf, f]) => (
            <tr key={tf} className="border-b border-line">
              <th scope="row" className={cn(TD, 'text-left font-num font-normal text-ink')}>{tf}</th>
              <td className={cn(TD, 'text-ink')}>{f.structure ?? '—'}</td>
              <td className={cn(TD, 'text-ink')}>{f.delivery ?? '—'}</td>
              <td className={cn(TD, 'font-num text-ink')}>{f.range ? `${price(f.range.low)} – ${price(f.range.high)}` : '—'}</td>
              <td className={cn(TD, 'text-ink-2')}>{f.range?.zone ?? '—'}</td>
              <td className={cn(TD, 'font-num text-ink-2')}>{f.range ? f.range.position.toFixed(2) : '—'}</td>
              <td className={cn(TD, 'text-ink-2')}>{f.range ? (f.range.valid ? 'holds' : 'broken') : '—'}</td>
            </tr>
          ))}
        </Table>
      </Section>

      <Section title="Arrays in play">
        {d.arrays.length ? (
          <Table label="Arrays in play"
            head={['Frame', 'Kind', 'Side', 'Zone', 'Formed', 'Where', 'Counts', 'Displaced', 'After a sweep']}>
            {d.arrays.map((a, i) => (
              <tr key={i} className="border-b border-line">
                <td className={cn(TD, 'font-num text-ink')}>{a.tf}</td>
                <td className={cn(TD, 'text-ink')}>{a.kind}</td>
                <td className={cn(TD, 'text-ink')}>{a.direction}</td>
                <td className={cn(TD, 'font-num text-ink')}>{price(a.low)} – {price(a.high)}</td>
                <td className={cn(TD, 'font-num text-ink-2')}>{a.formed !== null && a.formed !== undefined ? closeDate(a.formed) : '—'}</td>
                <td className={cn(TD, 'text-ink-2')}>{a.zone ?? '—'}</td>
                <td className={cn(TD, 'text-ink-2')}>{yes(a.counts)}</td>
                <td className={cn(TD, 'text-ink-2')}>{yes(a.displaced)}</td>
                <td className={cn(TD, 'text-ink-2')}>{yes(a.after_sweep)}</td>
              </tr>
            ))}
          </Table>
        ) : <p className="text-small text-ink-2">None in play.</p>}
      </Section>
    </div>
  )
}
