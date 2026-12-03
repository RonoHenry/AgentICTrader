/**
 * Settings (frontend-suite task 493, Requirements 16.1-16.6): the theme, the chart style, the time zone, the density
 * and the Compass's one setting, kept per browser and on their defaults without storage; and the Console API's
 * address, version and data root, read only.
 */
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { forgetPrefs } from '@/lib/prefs'
import { setDisplayZone } from '@/lib/time'
import { expectAccessible } from '@/test/axe'
import { okMeta } from '@/test/fixtures'
import { withQuery } from '@/test/render'
import { server } from '@/test/server'

import { Settings } from './Settings'

const html = document.documentElement

beforeEach(() => {
  localStorage.clear()
  forgetPrefs()                                          // each test is a new page
  html.removeAttribute('data-theme')
  html.removeAttribute('data-density')
  server.use(http.get('/api/meta', () => HttpResponse.json(okMeta)))
})

afterEach(() => {
  vi.restoreAllMocks()
  setDisplayZone('ny')
})

function show() {
  const Wrapper = withQuery()
  return render(<Wrapper><Settings /></Wrapper>)
}

const radio = (name: string) => screen.findByRole('radio', { name })

describe('the preferences', () => {
  it('are kept in this browser, and read back', async () => {
    const user = userEvent.setup()
    const { unmount } = show()
    await user.click(await radio('Light'))
    expect(localStorage.getItem('ait-theme')).toBe('light')
    expect(html).toHaveAttribute('data-theme', 'light')
    await user.click(await radio('Mono'))
    expect(localStorage.getItem('ait-chart-style')).toBe('mono')
    await user.click(await radio('UTC'))
    expect(localStorage.getItem('ait-time-zone')).toBe('utc')
    await user.click(await radio('Compact'))
    expect(localStorage.getItem('ait-density')).toBe('compact')
    expect(html).toHaveAttribute('data-density', 'compact')
    await user.click(screen.getByRole('checkbox', { name: 'Show the other sources before my call' }))
    expect(localStorage.getItem('ait-compass-others-first')).toBe('true')
    unmount()
    show()
    for (const name of ['Light', 'Mono', 'UTC', 'Compact']) expect(await radio(name)).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Show the other sources before my call' })).toBeChecked()
  })

  it('are the defaults without storage, said so, and still apply to this page', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
    const user = userEvent.setup()
    show()
    expect(await screen.findByText(/This browser keeps no settings/)).toBeInTheDocument()
    for (const name of ['System', 'TradingView', 'New York', 'Comfortable']) expect(await radio(name)).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Show the other sources before my call' })).not.toBeChecked()
    await user.click(await radio('Dark'))
    expect(html).toHaveAttribute('data-theme', 'dark')
    expect(await radio('Dark')).toBeChecked()
  })

  it('offer the four zones and say the trading date stays in New York', async () => {
    show()
    const zone = await screen.findByRole('group', { name: 'Show times in' })
    const zones = within(zone).getAllByRole('radio').map((r) => r.getAttribute('aria-label') ?? r.closest('label')?.textContent)
    expect(zones.slice(0, 3)).toEqual(['New York', 'UTC', 'Nairobi (EAT)'])
    expect(zones[3]).toMatch(/^This browser \(.+\)$/)
    expect(zone).toHaveTextContent('The trading date, the killzones and the charts stay on New York')
  })
})

describe('the Console API', () => {
  it("shows its address, version and data root, read only", async () => {
    show()
    const api = await screen.findByRole('region', { name: 'The Console API' })
    expect(await within(api).findByText('http://127.0.0.1:8780')).toBeInTheDocument()
    expect(within(api).getByText('0.1.0')).toBeInTheDocument()
    expect(within(api).getByText('D:\\fixture')).toBeInTheDocument()
    expect(within(api).queryAllByRole('textbox')).toHaveLength(0)
    expect(within(api).queryAllByRole('radio')).toHaveLength(0)
  })
})

describe('accessibility', () => {
  it('passes axe', async () => {
    const { container } = show()
    await screen.findByText('http://127.0.0.1:8780')
    await expectAccessible(container)
  })
})
