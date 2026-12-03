/** The alerts as a polite live log (frontend-suite Requirements 4.5, 18.2): read out as they arrive, never shouted. */
import Link from 'next/link'

import { Tag } from '@/ds/Tag'
import { formatTime } from '@/lib/time'

import type { Alert } from './alerts'

const TONE = { info: 'muted', warn: 'warn', crit: 'crit' } as const
const LABEL = { info: 'note', warn: 'warn', crit: 'alert' } as const

export function AlertsFeed({ alerts }: { alerts: Alert[] }) {
  return (
    <div role="log" aria-label="Alerts" aria-live="polite" className="max-h-96 overflow-y-auto">
      {alerts.length === 0 ? (
        <p className="text-ink-3">No alerts yet this session. State changes, refusals and controls appear here.</p>
      ) : (
        <ul className="divide-y divide-line">
          {alerts.map((a) => (
            <li key={a.id} className="flex items-start gap-2 py-1.5">
              <time dateTime={a.at} className="w-12 shrink-0 font-num tabular-nums text-small text-ink-3">
                {formatTime(a.at, { seconds: false, weekday: false })}
              </time>
              <div className="min-w-0 flex-1">
                <p className="text-ink"><Tag tone={TONE[a.tone]} className="mr-1.5">{LABEL[a.tone]}</Tag>{a.text}</p>
                {a.detail && <p className="font-voice text-small text-ink-2">{a.detail}</p>}
              </div>
              <Link href={a.href} aria-label={`Open in the journal: ${a.text}`}
                className="shrink-0 rounded-ctl text-small text-ink-2 underline-offset-2 hover:text-ink hover:underline">
                Journal
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
