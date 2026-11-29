/**
 * The theme, per browser (frontend-suite Requirements 16.1, 16.5): System (the default), Dark, Light or Solarized
 * Dark, kept in localStorage. THEME_BOOT runs inline in <head>, before the first paint, so a saved theme never
 * flashes the other one. Storage that is missing or throws leaves the system's choice.
 */
import { type Theme, THEMES } from '@/ds/tokens'

export const THEME_KEY = 'ait-theme'
export type ThemeChoice = 'system' | Theme
export const THEME_CHOICES: readonly ThemeChoice[] = ['system', ...THEMES]

/** The inline script: only a known theme is ever written to the page. */
export const THEME_BOOT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)});`
  + `if(${JSON.stringify(THEMES)}.indexOf(t)>=0){document.documentElement.setAttribute('data-theme',t)}}catch(e){}})();`

const isTheme = (value: unknown): value is Theme => (THEMES as readonly unknown[]).includes(value)

export function readTheme(): ThemeChoice {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    return isTheme(saved) ? saved : 'system'
  } catch {
    return 'system'
  }
}

export function applyTheme(choice: ThemeChoice, element: Element = document.documentElement): void {
  if (choice === 'system') element.removeAttribute('data-theme')
  else element.setAttribute('data-theme', choice)
}

export function saveTheme(choice: ThemeChoice): void {
  applyTheme(choice)
  try {
    localStorage.setItem(THEME_KEY, choice)
  } catch {
    // no storage: the choice holds until the page reloads
  }
}
