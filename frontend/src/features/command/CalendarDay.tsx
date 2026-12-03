/**
 * The day's news (frontend-suite Requirement 4.4): the high-impact releases in New York time, with the markets each
 * moves; past the imported calendar's last date it says so and how to bring it up to date. The engine's own rule is
 * said beside it: V1 applies no news blackout.
 */
import type { CalendarDay } from '@/api/client'
import { formatTime, formatTradingDate } from '@/lib/time'

const ALL_MARKETS = 8

export function CalendarDayView({ day }: { day: CalendarDay }) {
  return (
    <div className="space-y-2">
      {!day.covered ? (
        <div className="space-y-1">
          <p className="text-warn">
            The calendar ends {formatTradingDate(day.last_date, { year: true })}: {formatTradingDate(day.day)} isn&apos;t in it.
          </p>
          <p className="text-small text-ink-2">
            Export it again from MT5 (scripts/mql5/AgenticCalendarExport.mq5), then import it with{' '}
            <code className="font-num">python -m algo_research calendar --import &lt;export.csv&gt;</code>.
          </p>
        </div>
      ) : day.events.length === 0 ? (
        <p className="text-ink-3">No high-impact release today.</p>
      ) : (
        <ul className="divide-y divide-line">
          {day.events.map((e) => (
            <li key={`${e.at}-${e.event}`} className="grid grid-cols-[3rem_1fr] gap-x-2 py-1.5">
              <time dateTime={e.at} className="font-num tabular-nums text-ink">{formatTime(e.at, { seconds: false, weekday: false })}</time>
              <span className="text-ink">{e.event}</span>
              <span />
              <span className="text-small text-ink-3">
                {e.currency} · {e.markets.length >= ALL_MARKETS ? `all ${e.markets.length} markets` : e.markets.join(', ')}
                {e.forecast !== null && e.forecast !== undefined ? ` · forecast ${e.forecast}` : ''}
                {e.previous !== null && e.previous !== undefined ? ` · previous ${e.previous}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-small text-ink-2">{day.engine_note}.</p>
    </div>
  )
}
