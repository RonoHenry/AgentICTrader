/**
 * The demo account (frontend-suite Requirement 9.3): the balance, the equity, the budget a trade risks, and each
 * drawdown and the open trades as a meter against the risk gate's limit.
 */
import type { Account, Limits } from '@/api/client'
import { Meter } from '@/ds/Meter'
import { Money } from '@/ds/numbers'
import { formatMoney } from '@/lib/format'

const pct = (v: number) => `${v.toFixed(2)}%`

export function AccountView({ account, limits }: { account: Account; limits?: Limits | null }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <dl className="grid grid-cols-[8rem_1fr] gap-y-1">
        <dt className="text-ink-2">Balance</dt><dd><Money value={account.balance} className="text-ink" /></dd>
        <dt className="text-ink-2">Equity</dt><dd><Money value={account.equity} className="text-ink" /></dd>
        <dt className="text-ink-2">Budget a trade</dt>
        <dd>
          {account.budget != null && account.risk_per_trade != null ? (
            <>
              <Money value={account.budget} className="font-semibold text-ink" />
              <span className="block text-small text-ink-3">
                {pct(account.risk_per_trade * 100)} of the first balance, {formatMoney(account.first_balance)}
              </span>
            </>
          ) : (
            <span className="text-ink-3">not known: the runner&apos;s --risk isn&apos;t in its status</span>
          )}
        </dd>
      </dl>
      <div className="grid gap-3">
        {limits ? (
          <>
            <Meter label="Daily drawdown" value={account.daily_dd_pct} limit={limits.daily_dd_pct} format={pct} />
            <Meter label="Weekly drawdown" value={account.weekly_dd_pct} limit={limits.weekly_dd_pct} format={pct} />
            <Meter label="Open trades" value={account.open_trades} limit={limits.max_open_trades} format={String} />
          </>
        ) : (
          <p className="text-ink-3">The limits haven&apos;t loaded, so the meters can&apos;t be drawn.</p>
        )}
      </div>
    </div>
  )
}
