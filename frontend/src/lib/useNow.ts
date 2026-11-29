'use client'
/**
 * The time now, refreshed every `intervalMs` while `enabled`: for clocks and ages that tick on screen.
 *
 * It is null until the page has mounted. A server render (the build's static pages) and the browser's first render
 * must produce the same text, or React throws the server's HTML away and renders again, which also drops the theme
 * the boot script set on <html>. So anything showing "now" renders a dash first and the time once mounted.
 */
import { useEffect, useState } from 'react'

export function useNow(intervalMs = 1000, enabled = true): Date | null {
  const [now, setNow] = useState<Date | null>(null)
  useEffect(() => {
    if (!enabled) return
    setNow(new Date())
    const timer = setInterval(() => setNow(new Date()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs, enabled])
  return now
}
