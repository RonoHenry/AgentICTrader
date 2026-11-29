/** The timeline, the dialog and the toasts (frontend-suite Requirements 10.3, 11, 18.2). */
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef, useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { expectAccessible } from '@/test/axe'

import { Dialog } from './Dialog'
import { type Entry, KINDS, Timeline } from './Timeline'
import { ToastRegion } from './Toast'

const entries: Entry[] = (Object.keys(KINDS) as Entry['kind'][]).map((kind, i) => ({
  id: `e${i}`, at: `2026-12-01T14:0${i}:00Z`, kind, market: i % 2 ? 'XAUUSD' : null,
  title: `${kind} happened`, detail: i === 0 ? 'M1 CISD after the Asia-low sweep' : null,
}))

describe('the timeline', () => {
  it('shows each kind of entry with its label, its NY time and its market', () => {
    render(<Timeline label="Journal" entries={entries} />)
    for (const kind of Object.values(KINDS)) expect(screen.getAllByText(kind.label).length).toBeGreaterThan(0)
    expect(screen.getByText('Tue 09:00:00')).toBeInTheDocument()
    expect(screen.getAllByText('XAUUSD').length).toBeGreaterThan(0)
    expect(screen.getByText('M1 CISD after the Asia-low sweep')).toBeInTheDocument()
  })

  it('selects an entry, and marks the one selected', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    render(<Timeline label="Journal" entries={entries} selected="e2" onSelect={onSelect} />)
    expect(screen.getByRole('button', { name: /fill happened/ })).toHaveAttribute('aria-current', 'true')
    await user.click(screen.getByRole('button', { name: /intent happened/ }))
    expect(onSelect).toHaveBeenCalledWith('e1')
  })

  it('is accessible', async () => {
    const { container } = render(<Timeline label="Journal" entries={entries} selected="e0" onSelect={() => {}} />)
    await expectAccessible(container)
  })
})

function KillDialog({ onClose = () => {} }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const close = () => { setOpen(false); onClose() }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Kill switch</button>
      <Dialog open={open} title="Kill switch" onClose={close} initialFocus={cancel}>
        <p>The runner will close every position.</p>
        <button type="button" ref={cancel} onClick={close}>Cancel</button>
        <button type="button">Kill now</button>
      </Dialog>
    </>
  )
}

describe('the dialog', () => {
  it('opens named by its title, modal, with the safe button focused', async () => {
    const user = userEvent.setup()
    render(<KillDialog />)
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Kill switch' }))
    expect(screen.getByRole('dialog', { name: 'Kill switch' })).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
  })

  it('keeps the focus inside, both ways', async () => {
    const user = userEvent.setup()
    render(<KillDialog />)
    await user.click(screen.getByRole('button', { name: 'Kill switch' }))
    await user.tab()
    expect(screen.getByRole('button', { name: 'Kill now' })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await user.tab({ shift: true })
    expect(screen.getByRole('button', { name: 'Kill now' })).toHaveFocus()
  })

  it('closes on Escape and gives the focus back', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<KillDialog onClose={onClose} />)
    await user.click(screen.getByRole('button', { name: 'Kill switch' }))
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: 'Kill switch' })).toHaveFocus()
  })

  it('is accessible', async () => {
    const user = userEvent.setup()
    render(<KillDialog />)
    await user.click(screen.getByRole('button', { name: 'Kill switch' }))
    await expectAccessible(document.body)
  })
})

describe('the toasts', () => {
  const toasts = [
    { id: 't1', tone: 'info' as const, text: 'XAUUSD is ARMED' },
    { id: 't2', tone: 'warn' as const, text: 'US500 REFUSED · IN_TRADE' },
    { id: 't3', tone: 'crit' as const, text: 'Halted by you' },
  ]

  it('says the usual politely and the critical at once', () => {
    render(<ToastRegion toasts={toasts} onDismiss={() => {}} />)
    expect(screen.getByRole('status')).toHaveTextContent('XAUUSD is ARMED')
    expect(screen.getByRole('status')).toHaveTextContent('US500 REFUSED')
    expect(screen.getByRole('alert')).toHaveTextContent('Halted by you')
  })

  it('dismisses one', async () => {
    const user = userEvent.setup()
    const onDismiss = vi.fn()
    render(<ToastRegion toasts={toasts} onDismiss={onDismiss} />)
    await user.click(screen.getByRole('button', { name: 'Dismiss: Halted by you' }))
    expect(onDismiss).toHaveBeenCalledWith('t3')
  })

  it('is accessible', async () => {
    const { container } = render(<ToastRegion toasts={toasts} onDismiss={() => {}} />)
    await expectAccessible(container)
  })
})
