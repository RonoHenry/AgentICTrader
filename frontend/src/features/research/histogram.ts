/** A run's R per trade as counts in bins of `width` R, from the bin holding the lowest to the one holding the highest. */
export type Bin = { from: number; to: number; n: number }

export function histogram(rs: number[], width = 0.5): Bin[] {
  if (!rs.length) return []
  const lo = Math.floor(Math.min(...rs) / width) * width
  const hi = (Math.floor(Math.max(...rs) / width) + 1) * width
  const count = Math.round((hi - lo) / width)
  const bins: Bin[] = Array.from({ length: count }, (_, i) => ({ from: lo + i * width, to: lo + (i + 1) * width, n: 0 }))
  for (const r of rs) bins[Math.min(count - 1, Math.floor((r - lo) / width))].n += 1
  return bins
}
