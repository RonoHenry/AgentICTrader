/**
 * Preferences per browser (frontend-suite Requirement 16.5): kept in localStorage, read and written inside try/catch.
 * Without storage a choice is kept in memory, so it holds until the page reloads, and the defaults come back after.
 * Each write is announced, so every control showing that preference follows (the top bar's theme, the charts' style).
 */
export const PREF_EVENT = 'ait-pref'

const memory = new Map<string, string>()

export function readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const known = (v: string | null | undefined): v is T => v != null && (allowed as readonly string[]).includes(v)
  try {
    const saved = localStorage.getItem(key)
    if (known(saved)) return saved
  } catch {
    // no storage: what this page chose, else the default
  }
  const held = memory.get(key)
  return known(held) ? held : fallback
}

/** Keep `value` under `key`; false when this browser keeps nothing (the choice lasts this page only). */
export function writePref(key: string, value: string): boolean {
  memory.set(key, value)
  let kept = true
  try {
    localStorage.setItem(key, value)
  } catch {
    kept = false
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PREF_EVENT, { detail: key }))
  return kept
}

/** Call `then` when `key` changes here or in another tab; returns the unsubscribe. */
export function onPref(key: string, then: () => void): () => void {
  const here = (e: Event) => { if ((e as CustomEvent<string>).detail === key) then() }
  const elsewhere = (e: StorageEvent) => { if (e.key === key) then() }
  window.addEventListener(PREF_EVENT, here)
  window.addEventListener('storage', elsewhere)
  return () => {
    window.removeEventListener(PREF_EVENT, here)
    window.removeEventListener('storage', elsewhere)
  }
}

/** What this page chose without storage, forgotten: as a new page starts (tests start each one so). */
export function forgetPrefs(): void {
  memory.clear()
}

/** Whether this browser keeps preferences at all (a private window or blocked storage doesn't). */
export function storageWorks(): boolean {
  try {
    const probe = 'ait-probe'
    localStorage.setItem(probe, '1')
    localStorage.removeItem(probe)
    return true
  } catch {
    return false
  }
}
