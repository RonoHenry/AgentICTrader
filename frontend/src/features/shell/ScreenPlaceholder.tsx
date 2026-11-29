/**
 * A screen not built yet (frontend-suite Requirement 3): named by its heading like every screen, it says it isn't
 * built, which task builds it and what it will show. Nothing on it pretends to be data.
 */
import { Panel } from '@/ds/Panel'

import { SCREENS, type ScreenId } from './screens'

export function ScreenPlaceholder({ screen, market }: { screen: ScreenId; market?: string }) {
  const s = SCREENS.find((x) => x.id === screen)!
  return (
    <div className="max-w-3xl space-y-3">
      <h1 className="text-heading font-semibold text-ink">{market ? `${s.label} · ${market}` : s.label}</h1>
      <Panel title="Not built yet">
        <p className="text-ink">{s.label} arrives with task {s.task}.</p>
        <p className="mt-1 text-ink-2">It will show {s.shows}.</p>
        <p className="mt-3 text-small text-ink-3">
          The top bar above is live: the runner&apos;s heartbeat, the side, the broker, the clock and the stream.
        </p>
      </Panel>
    </div>
  )
}
