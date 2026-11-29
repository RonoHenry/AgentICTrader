/**
 * The Journal's entries in time order (frontend-suite Requirement 11): each with its NY time, its kind, its market,
 * what happened and, in the agent's voice, why. An entry can be selected to show its chain (task 480 adds the
 * chain pane and virtualises the list).
 */
import { formatNy } from '@/lib/time'
import { cn } from '@/lib/utils'

export const KINDS = {
  transition: { label: 'Machine', glyph: '◆' },
  intent: { label: 'Intent', glyph: '→' },
  fill: { label: 'Fill', glyph: '▸' },
  exit: { label: 'Exit', glyph: '✕' },
  bridge: { label: 'Bridge', glyph: '⇄' },
  broker: { label: 'Broker', glyph: '▣' },
  control: { label: 'Control', glyph: '■' },
  call: { label: 'Call', glyph: '⌖' },
} as const

export type Entry = {
  id: string
  at: string
  kind: keyof typeof KINDS
  market?: string | null
  title: string
  detail?: string | null
}

function Row({ entry }: { entry: Entry }) {
  const kind = KINDS[entry.kind]
  return (
    <>
      <time dateTime={entry.at} className="font-num tabular-nums text-ink-3">{formatNy(entry.at)}</time>
      <span className="inline-flex items-center gap-1 text-label uppercase text-ink-2">
        <span aria-hidden="true">{kind.glyph}</span>{kind.label}
      </span>
      <span className="font-num text-ink-2">{entry.market ?? '—'}</span>
      <span className="text-ink">
        {entry.title}
        {entry.detail && <span className="block font-voice text-ink-2">{entry.detail}</span>}
      </span>
    </>
  )
}

const GRID = 'grid w-full grid-cols-[7rem_6rem_5rem_1fr] items-baseline gap-2 px-2 py-1.5 text-left'

export function Timeline({ label, entries, selected, onSelect }:
  { label: string; entries: Entry[]; selected?: string; onSelect?: (id: string) => void }) {
  return (
    <ol aria-label={label} className="divide-y divide-line">
      {entries.map((entry) => (
        <li key={entry.id}>
          {onSelect ? (
            <button type="button" aria-current={selected === entry.id ? 'true' : undefined}
              onClick={() => onSelect(entry.id)}
              className={cn(GRID, 'hover:bg-panel-2', selected === entry.id && 'bg-panel-3')}>
              <Row entry={entry} />
            </button>
          ) : (
            <div className={GRID}><Row entry={entry} /></div>
          )}
        </li>
      ))}
    </ol>
  )
}
