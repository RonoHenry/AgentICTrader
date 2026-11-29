/** The living style guide (frontend-suite Requirement 17.5): every primitive in its states, in every theme. */
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { THEMES } from '@/ds/tokens'
import { expectAccessible } from '@/test/axe'

import { SECTIONS, StyleGuide } from './StyleGuide'

describe('the style guide', () => {
  it('has a section for every primitive', () => {
    render(<StyleGuide />)
    for (const section of SECTIONS) expect(screen.getByRole('heading', { name: section, level: 2 })).toBeInTheDocument()
  })

  it('shows the panel in each of its states', () => {
    render(<StyleGuide />)
    for (const state of ['LOADING', 'OK', 'NO_DATA', 'STALE', 'UNREADABLE', 'OFFLINE']) {
      expect(document.querySelector(`[data-state="${state}"]`)).not.toBeNull()
    }
  })

  it.each(THEMES)('switches to %s, and stays accessible', async (theme) => {
    const user = userEvent.setup()
    const { container } = render(<StyleGuide />)
    await user.click(screen.getByRole('button', { name: new RegExp(`^${theme}`, 'i') }))
    expect(container.querySelector('[data-guide]')).toHaveAttribute('data-theme', theme)
    await expectAccessible(container)
  })
})
