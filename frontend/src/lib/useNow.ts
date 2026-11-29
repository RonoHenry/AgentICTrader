'use client'
/** The time now, refreshed every `intervalMs` while `enabled`: for ages that tick on screen. */
import { useEffect, useState } from 'react'

export function useNow(intervalMs = 1000, enabled = true): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!enabled) return
    const timer = setInterval(() => setNow(new Date()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs, enabled])
  return now
}
