'use client'
/**
 * The Compass (frontend-suite Requirement 7): the trader's weekly calls, which the runner trades on (CALL is its
 * default source: without calls the demo trades nothing). The week lives in the URL (`?week=`).
 */
import { useMemo } from 'react'

import { useCalls, useCallsOthers, useCallsScorecard, useMeta } from '@/api/queries'
import { Panel } from '@/ds/Panel'
import { formatTradingDate } from '@/lib/time'
import { useNow } from '@/lib/useNow'

import { CallsTable } from './CallsTable'
import { History } from './History'
import { useOthersFirst } from './prefs'
import { shiftWeek } from './time'

const WEEK = /^\d{4}-\d{2}-\d{2}$/

type Props = { search: string; onSearch: (search: string) => void; now?: Date }

export function Compass({ search, onSearch, now }: Props) {
  const asked = new URLSearchParams(search).get('week')
  const week = asked && WEEK.test(asked) ? asked : undefined
  const calls = useCalls(week)
  const others = useCallsOthers(week)
  const card = useCallsScorecard()
  const meta = useMeta()
  const mounted = useNow()
  const clock = now ?? mounted
  const reveal = useOthersFirst()
  const data = calls.data?.data
  const shown = week ?? data?.week
  const digits = meta.data?.data?.digits ?? {}
  const markets = useMemo(() => data?.rows.map((r) => r.market) ?? [], [data])
  const go = (days: number) => shown && onSearch(`week=${shiftWeek(shown, days)}`)

  const nav = 'rounded-ctl border border-edge px-2 py-0.5 text-small text-ink hover:bg-panel-2 disabled:opacity-50'
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-heading font-semibold text-ink">Compass</h1>
        <span className="flex items-center gap-2">
          <button type="button" className={nav} disabled={!shown} onClick={() => go(-7)}>Previous week</button>
          <button type="button" className={nav} disabled={!shown} onClick={() => go(7)}>Next week</button>
        </span>
      </div>
      <Panel title={data ? `Week of ${formatTradingDate(data.week, { year: true })} (NY)` : 'This week'}
        aside={data ? `${data.called} of ${data.rows.length} called · saved calls reach the runner at its next cycle` : undefined}
        answer={calls}>
        {(week) => clock
          ? <CallsTable week={week} digits={digits} others={others.data?.data} reveal={reveal} now={clock} />
          : <p className="text-ink-3">Reading the clock…</p>}
      </Panel>
      <Panel title="History" aside="your calls, scored on the week's bars" answer={card}>
        {(scores) => <History card={scores} markets={markets} />}
      </Panel>
    </div>
  )
}
