/**
 * The theme (frontend-suite Requirements 16.1, 16.5): chosen per browser, applied before the first paint by an inline
 * script, and safe when storage is missing or throws.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { applyTheme, readTheme, saveTheme, THEME_BOOT, THEME_KEY } from './theme'

const boot = () => new Function(THEME_BOOT)()
const html = () => document.documentElement

afterEach(() => {
  localStorage.clear()
  html().removeAttribute('data-theme')
  vi.restoreAllMocks()
})

describe('the theme', () => {
  it.each(['dark', 'light', 'solarized'])('the boot script applies a saved %s before paint', (theme) => {
    localStorage.setItem(THEME_KEY, theme)
    boot()
    expect(html()).toHaveAttribute('data-theme', theme)
  })

  it('leaves the system to choose when nothing (or System, or nonsense) is saved', () => {
    boot()
    expect(html()).not.toHaveAttribute('data-theme')
    localStorage.setItem(THEME_KEY, 'system')
    boot()
    expect(html()).not.toHaveAttribute('data-theme')
    localStorage.setItem(THEME_KEY, '"><script>')
    boot()
    expect(html()).not.toHaveAttribute('data-theme')
  })

  it('runs without storage: no error, the system default', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    expect(boot).not.toThrow()
    expect(readTheme()).toBe('system')
    expect(html()).not.toHaveAttribute('data-theme')
  })

  it('saves and applies a choice, and System clears it', () => {
    saveTheme('solarized')
    expect(localStorage.getItem(THEME_KEY)).toBe('solarized')
    expect(html()).toHaveAttribute('data-theme', 'solarized')
    expect(readTheme()).toBe('solarized')
    saveTheme('system')
    expect(html()).not.toHaveAttribute('data-theme')
    expect(readTheme()).toBe('system')
  })

  it('still applies a choice when storage refuses to save it', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    expect(() => saveTheme('light')).not.toThrow()
    expect(html()).toHaveAttribute('data-theme', 'light')
  })

  it('applies to any element', () => {
    const el = document.createElement('div')
    applyTheme('dark', el)
    expect(el).toHaveAttribute('data-theme', 'dark')
  })
})
