'use client'
/**
 * The density (frontend-suite Requirement 16.3, design.md "Density"): comfortable (32 px table rows) or compact
 * (26 px). It is `data-density` on <html>, which sets the rows' padding (`--row-y`, tokens.css). DENSITY_BOOT runs
 * inline in <head> with the theme's, so a saved density is there before the first paint. A virtualised table needs
 * its rows' height in pixels: `useRowHeight` follows the attribute.
 */
import { useEffect, useState } from 'react'

import { readPref, writePref } from './prefs'

export type Density = 'comfortable' | 'compact'
export const DENSITIES: readonly Density[] = ['comfortable', 'compact']
export const DENSITY_KEY = 'ait-density'

export const DENSITY_BOOT = `(function(){try{if(localStorage.getItem(${JSON.stringify(DENSITY_KEY)})==='compact')`
  + `{document.documentElement.setAttribute('data-density','compact')}}catch(e){}})();`

export function readDensity(): Density {
  return readPref(DENSITY_KEY, DENSITIES, 'comfortable')
}

export function applyDensity(density: Density, element: Element = document.documentElement): void {
  if (density === 'compact') element.setAttribute('data-density', 'compact')
  else element.removeAttribute('data-density')
}

export function saveDensity(density: Density): void {
  applyDensity(density)
  writePref(DENSITY_KEY, density)
}

/** `comfortable` px, or `compact` px while <html> says so; comfortable until mounted, as the server renders. */
export function useRowHeight(comfortable: number, compact: number): number {
  const [dense, setDense] = useState(false)
  useEffect(() => {
    const html = document.documentElement
    const read = () => setDense(html.getAttribute('data-density') === 'compact')
    read()
    const watch = new MutationObserver(read)
    watch.observe(html, { attributes: true, attributeFilter: ['data-density'] })
    return () => watch.disconnect()
  }, [])
  return dense ? compact : comfortable
}
