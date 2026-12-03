/** The rail (frontend-suite Requirements 1.1, 1.3, 1.5): nine screens, the one open marked, counts that need you. */
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { expectAccessible } from '@/test/axe'

import { Rail } from './Rail'
import { hrefFor, SCREENS } from './screens'

describe('the screens', () => {
  it('are nine, keyed 1 to 9, in the design\'s order', () => {
    expect(SCREENS.map((s) => s.label)).toEqual(
      ['Command', 'Charts', 'Compass', 'Map', 'Hands', 'Journal', 'Scorecard', 'Research', 'Settings'])
    expect(SCREENS.map((s) => s.key)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9'])
  })

  it('carry the market in the URL where they show one', () => {
    const charts = SCREENS.find((s) => s.id === 'charts')!
    expect(hrefFor(charts, 'EURUSD')).toBe('/charts/EURUSD')
    expect(hrefFor(SCREENS.find((s) => s.id === 'map')!, 'US500')).toBe('/map/US500')
    expect(hrefFor(SCREENS[0], 'EURUSD')).toBe('/')
  })
})

describe('the rail', () => {
  it('links every screen, with its key', () => {
    render(<Rail pathname="/hands" market="XAUUSD" badges={{}} />)
    const nav = screen.getByRole('navigation', { name: 'Screens' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual(
      ['/', '/charts/XAUUSD', '/compass', '/map/XAUUSD', '/hands', '/journal', '/scorecard', '/research', '/settings'])
    expect(within(nav).getByRole('link', { name: /Command/ })).toHaveAccessibleName(/key 1/)
  })

  it('opens Noculus, the blind tool, in its own tab apart from the screens', () => {
    render(<Rail pathname="/hands" market="XAUUSD" badges={{}} noculusUrl="http://127.0.0.1:8765" />)
    const nav = screen.getByRole('navigation', { name: 'Screens' })
    const noculus = within(nav).getByRole('link', { name: /^Noculus/ })
    expect(noculus).toHaveAttribute('href', 'http://127.0.0.1:8765')
    expect(noculus).toHaveAttribute('target', '_blank')
    expect(noculus).toHaveAttribute('rel', 'noopener noreferrer')
    expect(noculus).toHaveAccessibleName('Noculus, blind practice, opens in a new tab')
    expect(noculus).not.toHaveAttribute('aria-current')
  })

  it('has no Noculus link before the API says where it is', () => {
    render(<Rail pathname="/hands" market="XAUUSD" badges={{}} />)
    expect(screen.queryByRole('link', { name: /^Noculus/ })).toBeNull()
  })

  it('marks the screen that is open', () => {
    const { rerender } = render(<Rail pathname="/hands" market="XAUUSD" badges={{}} />)
    expect(screen.getByRole('link', { name: /Hands/ })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: /Command/ })).not.toHaveAttribute('aria-current')
    rerender(<Rail pathname="/charts/EURUSD" market="EURUSD" badges={{}} />)
    expect(screen.getByRole('link', { name: /Charts/ })).toHaveAttribute('aria-current', 'page')
    rerender(<Rail pathname="/" market="EURUSD" badges={{}} />)
    expect(screen.getByRole('link', { name: /Command/ })).toHaveAttribute('aria-current', 'page')
  })

  it('shows a count where something needs attention, in words too', () => {
    render(<Rail pathname="/" market="XAUUSD" badges={{ hands: 3, command: 1 }} />)
    expect(screen.getByRole('link', { name: /Hands/ })).toHaveAccessibleName(/3 need attention/)
    expect(screen.getByRole('link', { name: /Command/ })).toHaveAccessibleName(/1 needs attention/)
    expect(screen.getByRole('link', { name: /Journal/ })).not.toHaveAccessibleName(/attention/)
  })

  it('is accessible', async () => {
    const { container } = render(<Rail pathname="/" market="XAUUSD" badges={{ hands: 2 }} />)
    await expectAccessible(container)
  })
})
