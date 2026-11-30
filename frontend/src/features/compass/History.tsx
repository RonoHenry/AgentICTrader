'use client'
/**
 * The calls' history (frontend-suite Requirements 7.6, 2.3, 2.4): the hit rate of the final weeks with its 95%
 * interval against the 50% coin and the 57-60% break-even, or "n too small" under 20; and each past week, market by
 * market: right, wrong, running or not scored, each saying why.
 */
import type { CallScore, CallsScorecard } from '@/api/client'
import { CIBar } from '@/ds/CIBar'
import { formatPct } from '@/lib/format'
import { formatTradingDate } from '@/lib/time'

const MIN_N = 20

function mark(score: CallScore): { text: string; title: string } {
  const who = `${score.market}: ${score.side}`
  if (score.side === 'NONE') return { text: '—', title: `${who}: no side to score` }
  if (!score.final) return { text: 'running', title: `${who}, running${score.note ? `: ${score.note}` : ''}` }
  if (!score.scored) return { text: '·', title: `${who}, not scored: ${score.note ?? 'no bars'}` }
  const how = score.outcome ? ` (${score.outcome})` : ''
  return score.hit ? { text: '✓', title: `${who}, right${how}` } : { text: '✗', title: `${who}, wrong${how}` }
}

export function History({ card, markets }: { card: CallsScorecard; markets: string[] }) {
  const { total } = card
  const weeks = [...new Set(card.rows.map((r) => r.week))].sort().reverse()
  return (
    <div className="space-y-3">
      <CIBar label="Your weekly calls" estimate={total.rate ?? 0} low={total.low ?? 0} high={total.high ?? 0} n={total.n}
        minN={MIN_N} domain={[0, 1]} format={(v) => formatPct(v)}
        nulls={[{ label: 'coin', at: card.coin },
                { label: 'break-even', band: [card.break_even[0], card.break_even[1]] as const }]} />
      <div className="overflow-auto">
        <table aria-label="Past weeks" className="w-full border-collapse text-small">
          <thead>
            <tr>
              <th scope="col" className="border-b border-line px-2 py-1 text-left text-label uppercase text-ink-3">Week</th>
              {markets.map((m) => (
                <th key={m} scope="col" className="border-b border-line px-2 py-1 text-left text-label uppercase text-ink-3">{m}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week} className="border-b border-line">
                <th scope="row" className="px-2 py-1 text-left font-num text-ink">{formatTradingDate(week)}</th>
                {markets.map((m) => {
                  const score = card.rows.find((r) => r.week === week && r.market === m)
                  if (!score) return <td key={m} className="px-2 py-1 text-ink-3">–</td>
                  const { text, title } = mark(score)
                  return (
                    <td key={m} className="px-2 py-1">
                      <span title={title} className={text === '✗' ? 'text-crit' : text === '✓' ? 'text-long' : 'text-ink-3'}>{text}</span>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
