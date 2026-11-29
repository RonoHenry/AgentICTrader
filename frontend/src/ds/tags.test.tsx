/** The tags (frontend-suite Requirement 17.2): the side never by colour alone, the machine's stage, the bridge. */
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { expectAccessible } from '@/test/axe'

import { DecisionTag } from './DecisionTag'
import { Kbd } from './Kbd'
import { SideTag } from './SideTag'
import { STAGES, StateChip } from './StateChip'
import { Tag } from './Tag'

describe('the side', () => {
  it.each([
    ['BULLISH', '▲', 'long'], ['BEARISH', '▼', 'short'], ['LONG', '▲', 'long'], ['SHORT', '▼', 'short'],
    ['NONE', '—', 'none'],
  ] as const)('%s carries %s and its word', (side, glyph, tone) => {
    const { container } = render(<SideTag side={side} />)
    const tag = container.firstElementChild as HTMLElement
    expect(tag).toHaveTextContent(glyph)
    expect(tag).toHaveTextContent(side)
    expect(tag).toHaveAttribute('data-side', tone)
  })

  it('marks an unvalidated source, in words too', () => {
    const { container } = render(<SideTag side="BEARISH" unvalidated />)
    expect(container.firstElementChild).toHaveAttribute('data-unvalidated', 'true')
    expect(screen.getByText(/unvalidated/)).toBeInTheDocument()
  })

  it('shows a side it does not know as it is, neutral', () => {
    const { container } = render(<SideTag side="SIDEWAYS" />)
    expect(container.firstElementChild).toHaveTextContent('SIDEWAYS')
    expect(container.firstElementChild).toHaveAttribute('data-side', 'none')
  })
})

describe('the machine state', () => {
  it('reads each state in words, with its stage', () => {
    for (const state of STAGES) {
      const { unmount } = render(<StateChip state={state} />)
      expect(screen.getByText(state.replace('_', ' '))).toBeInTheDocument()
      unmount()
    }
    render(<StateChip state="ARMED" />)
    expect(screen.getByText(/stage 3 of 5/)).toBeInTheDocument()
  })

  it('FLAT has no stage; an unknown state shows as it is', () => {
    const { unmount } = render(<StateChip state="FLAT" />)
    expect(screen.queryByText(/stage/)).toBeNull()
    unmount()
    render(<StateChip state="DANCING" />)
    expect(screen.getByText('DANCING')).toBeInTheDocument()
  })
})

describe('the bridge decision', () => {
  it.each([
    ['SENT', null, 'SENT', 'agent'], ['REFUSED', 'IN_TRADE', 'REFUSED · IN_TRADE', 'warn'],
    ['MISSED', 'STALE', 'MISSED · STALE', 'muted'], ['CLOSED', null, 'CLOSED', 'ink'],
    ['CLOSE_FAILED', 'BROKER_ERROR', 'CLOSE_FAILED · BROKER_ERROR', 'crit'],
  ] as const)('%s with %s reads "%s"', (event, reason, text, tone) => {
    const { container } = render(<DecisionTag event={event} reason={reason} />)
    expect(container.firstElementChild).toHaveTextContent(text)
    expect(container.firstElementChild).toHaveAttribute('data-tone', tone)
  })
})

describe('the plain tag and the key', () => {
  it('a tag carries its tone', () => {
    const { container } = render(<Tag tone="warn">UNVALIDATED</Tag>)
    expect(container.firstElementChild).toHaveAttribute('data-tone', 'warn')
    expect(container.firstElementChild).toHaveTextContent('UNVALIDATED')
  })

  it('a key is a kbd', () => {
    const { container } = render(<Kbd>?</Kbd>)
    expect(container.querySelector('kbd')).toHaveTextContent('?')
  })

  it('all are accessible', async () => {
    const { container } = render(
      <div>
        <SideTag side="BULLISH" /><SideTag side="BEARISH" unvalidated /><SideTag side="NONE" />
        {STAGES.map((s) => <StateChip key={s} state={s} />)}
        <DecisionTag event="REFUSED" reason="RISK" /><Tag tone="crit">HALTED</Tag><Kbd>Esc</Kbd>
      </div>)
    await expectAccessible(container)
  })
})
