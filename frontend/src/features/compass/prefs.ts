'use client'
/**
 * The Compass's one setting (frontend-suite Requirement 7.7, FE-D13): the other sources stay hidden until the
 * trader's own call for the market is saved, so they can't anchor it. The trader can show them first instead; the
 * Settings screen (task 493) holds the switch. Kept in this browser's localStorage, read once mounted.
 */
import { useEffect, useState } from 'react'

export const OTHERS_FIRST_KEY = 'ait-compass-others-first'

export function readOthersFirst(): boolean {
  try {
    return localStorage.getItem(OTHERS_FIRST_KEY) === 'true'
  } catch {
    return false
  }
}

export function saveOthersFirst(on: boolean): void {
  try {
    localStorage.setItem(OTHERS_FIRST_KEY, on ? 'true' : 'false')
    window.dispatchEvent(new StorageEvent('storage', { key: OTHERS_FIRST_KEY }))
  } catch {
    // a private window: the setting lasts this page only
  }
}

/** Whether the others show before the trader's call: false until mounted, so the server's HTML never guesses. */
export function useOthersFirst(): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    setOn(readOthersFirst())
    const changed = (e: StorageEvent) => { if (e.key === OTHERS_FIRST_KEY) setOn(readOthersFirst()) }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  return on
}
