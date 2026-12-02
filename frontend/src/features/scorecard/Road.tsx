/**
 * The road to real money (frontend-suite Requirement 12.3): replay, demo, small live, live. Each stage shows its
 * pre-registered bar, the files that registered it and hold its result, and where the evidence stands. A stage
 * without a bar says "no pre-registered bar yet" and shows no target. A passed stage carries its test's name
 * (`data-passed-test`): the only place the words Requirement 2.6 keeps may appear.
 */
import type { RoadStage } from '@/api/client'
import { Tag, type Tone } from '@/ds/Tag'

const STATUS: Record<RoadStage['status'], { text: string; tone: Tone; glyph: string }> = {
  passed: { text: 'passed', tone: 'agent', glyph: '✓' },
  failed: { text: 'failed', tone: 'crit', glyph: '✗' },
  open: { text: 'registered, no result', tone: 'ink', glyph: '…' },
  'no bar': { text: 'no bar', tone: 'muted', glyph: '·' },
  waits: { text: 'waits', tone: 'muted', glyph: '·' },
}

export function Road({ stages }: { stages: RoadStage[] }) {
  return (
    <ol aria-label="Road to real money" className="space-y-3">
      {stages.map((s, i) => {
        const status = STATUS[s.status]
        const passed = s.status === 'passed' && s.verdict ? s.verdict : undefined
        return (
          <li key={s.id} data-passed-test={passed} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2">
            <span className="font-num text-ink-3">{i + 1}</span>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-ink">{s.name}</span>
                <Tag tone={status.tone}><span aria-hidden="true">{status.glyph}</span>{status.text}</Tag>
                {s.verdict && <span className="font-num text-small text-ink-2">{s.verdict}</span>}
              </div>
              {s.bar && <p className="text-small text-ink">Bar: {s.bar}</p>}
              {s.registered && <p className="font-num text-label text-ink-3">registered in {s.registered}</p>}
              {s.result && <p className="font-num text-label text-ink-3">result in {s.result}</p>}
              {s.evidence && <p className="text-small text-ink-2">{s.evidence}</p>}
              {s.note && <p className="text-small text-ink-2">{s.note}</p>}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
