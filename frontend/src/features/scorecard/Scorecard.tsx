'use client'
/**
 * The Scorecard (frontend-suite Requirement 12): whether each part of the system is better than its null on the
 * evidence so far, the demo account's equity, and how far the demo is from the bar for real money.
 *
 * Every number comes from `GET /api/scorecard`. The rows are the evidence in a fixed order: nothing is fitted, weighted
 * or ranked (12.5). The stream refreshes it when the calls, the ledger, the journals or the account change.
 */
import { useScorecard } from '@/api/queries'
import { Panel } from '@/ds/Panel'

import { Equity } from './Equity'
import { Noculus } from './Noculus'
import { Parts } from './Parts'
import { Road } from './Road'

export function Scorecard() {
  const answer = useScorecard()
  return (
    <div className="space-y-3">
      <h1 className="text-heading font-semibold text-ink">Scorecard</h1>
      <Panel title="Each part against its null" answer={answer}>
        {(card) => <Parts rows={card.rows} />}
      </Panel>
      <Noculus />
      <div className="grid items-start gap-3 xl:grid-cols-2">
        <Panel title="Demo account" answer={answer}>
          {(card) => <Equity curve={card.equity} />}
        </Panel>
        <Panel title="Road to real money" answer={answer}>
          {(card) => (
            <div className="space-y-2">
              <Road stages={card.road.stages} />
              <p className="font-num text-label text-ink-3">
                from {card.road.source}
                {card.road.state === 'NO_DATA' ? ': not written yet, so no stage has a bar' : card.road.note ? `: ${card.road.note}` : ''}
              </p>
            </div>
          )}
        </Panel>
      </div>
    </div>
  )
}
