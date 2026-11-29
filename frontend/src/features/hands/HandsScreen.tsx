'use client'
/**
 * Hands: the execution and the account (frontend-suite Requirement 9). What the bridge sent or refused, what the
 * broker holds and how it compares with the paper, and how much of each limit is used. Read-only: the controls are
 * in the top bar (task 479).
 */
import { useAccount, useBridge, useLedger, useLimits, useMeta } from '@/api/queries'
import { Panel } from '@/ds/Panel'

import { AccountView } from './AccountView'
import { DecisionsTable } from './DecisionsTable'
import { LimitsView } from './LimitsView'
import { PaperOnlyList } from './PaperOnlyList'
import { TradesTable } from './TradesTable'

export function HandsScreen() {
  const account = useAccount()
  const limits = useLimits()
  const ledger = useLedger()
  const bridge = useBridge()
  const meta = useMeta()
  const digits = meta.data?.data?.digits ?? {}
  const limitsData = limits.data?.state === 'OK' ? limits.data.data : null

  return (
    <div className="space-y-4">
      <h1 className="text-heading font-semibold text-ink">Hands</h1>
      <div className="grid gap-4 xl:grid-cols-[1fr_22rem]">
        <Panel title="Account" aside="the MT5 demo, as the runner last synced it" answer={account}>
          {(a) => <AccountView account={a} limits={limitsData} />}
        </Panel>
        <Panel title="Limits" aside="read-only" answer={limits}>
          {(l) => <LimitsView limits={l} />}
        </Panel>
      </div>
      <Panel title="Broker trades" aside="the runner's own, from its ledger" answer={ledger}>
        {(book) => (
          <div className="space-y-4">
            <TradesTable book={book} digits={digits} />
            <section aria-labelledby="paper-only" className="space-y-1">
              <h3 id="paper-only" className="text-small font-semibold uppercase text-ink-3">Paper trades the broker never got</h3>
              <PaperOnlyList items={book.paper_only} digits={digits} />
            </section>
          </div>
        )}
      </Panel>
      <Panel title="Bridge decisions" aside="each intent, decided once" answer={bridge}>
        {(decisions) => <DecisionsTable decisions={decisions} />}
      </Panel>
    </div>
  )
}
