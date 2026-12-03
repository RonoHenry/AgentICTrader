'use client'
/**
 * The Compass's one setting (frontend-suite Requirement 7.7, FE-D13): the other sources stay hidden until the
 * trader's own call for the market is saved, so they can't anchor it. The trader can show them first instead; the
 * Settings screen (task 493) holds the switch. Kept in this browser's localStorage, read once mounted.
 */
import { useEffect, useState } from 'react'

import { onPref, readPref, writePref } from '@/lib/prefs'

export const OTHERS_FIRST_KEY = 'ait-compass-others-first'

export function readOthersFirst(): boolean {
  return readPref(OTHERS_FIRST_KEY, ['true', 'false'], 'false') === 'true'
}

export function saveOthersFirst(on: boolean): void {
  writePref(OTHERS_FIRST_KEY, on ? 'true' : 'false')        // without storage: this page only
}

/** Whether the others show before the trader's call: false until mounted, so the server's HTML never guesses. */
export function useOthersFirst(): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const read = () => setOn(readOthersFirst())
    read()
    return onPref(OTHERS_FIRST_KEY, read)
  }, [])
  return on
}
