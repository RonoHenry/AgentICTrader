'use client'
/**
 * Command: the loop now (frontend-suite Requirement 4). What each part of the system is doing on each market and why,
 * the broker beside the paper, the day's news and the alerts. Everything comes from the Console API, live through
 * the stream; nothing here is made up.
 */
import { useRouter } from 'next/navigation'

import { useCalendar, useControl, useLedger, useMeta, useStatus } from '@/api/queries'
import { Panel } from '@/ds/Panel'

import { useAlerts } from './alerts'
import { AlertsFeed } from './AlertsFeed'
import { BrokerSync } from './BrokerSync'
import { CalendarDayView } from './CalendarDay'
import { LoopStrip } from './LoopStrip'
import { MarketsTable } from './MarketsTable'

export function CommandScreen({ onOpen }: { onOpen?: (market: string) => void }) {
  const router = useRouter()
  const open = onOpen ?? ((market: string) => router.push(`/charts/${market}`))
  const status = useStatus()
  const meta = useMeta()
  const ledger = useLedger()
  const calendar = useCalendar()
  const control = useControl()
  const alerts = useAlerts(status.data, control.data)
  const digits = meta.data?.data?.digits ?? {}
  const book = ledger.data?.state === 'OK' ? ledger.data.data ?? undefined : undefined

  return (
    <div className="space-y-4">
      <h1 className="text-heading font-semibold text-ink">Command</h1>
      <LoopStrip status={status.data?.data} />
      <div className="grid gap-4 2xl:grid-cols-[1fr_24rem]">
        <div className="min-w-0 space-y-4">
          <Panel title="Markets" answer={status}>
            {(data) => <MarketsTable markets={data.markets} digits={digits} book={book} onOpen={open} />}
          </Panel>
          <Panel title="Broker sync" aside="the last cycle" answer={status}>
            {(data) => (
              <BrokerSync events={data.broker_sync}
                toBroker={data.broker === 'mt5' || data.markets.some((m) => m.broker_events !== null && m.broker_events !== undefined)} />
            )}
          </Panel>
        </div>
        <div className="min-w-0 space-y-4">
          <Panel title="Alerts" aside="since the Console opened">
            <AlertsFeed alerts={alerts} />
          </Panel>
          <Panel title="Today (NY)" aside="high-impact releases" answer={calendar}>
            {(day) => <CalendarDayView day={day} />}
          </Panel>
        </div>
      </div>
    </div>
  )
}
