/**
 * npm run budget: each page route's first-load JavaScript, gzipped, against 250 KB (frontend-suite Requirement 19.5).
 *
 * It reads the build's app-build-manifest.json (in NEXT_DIST_DIR, else .next). A page's first load is its own chunks
 * plus those of every layout above it, each chunk counted once.
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

export const LIMIT_KB = 250

/** "/a/b/page" -> ["/layout", "/a/layout", "/a/b/layout"]: the root layout, then each segment's. */
export function layoutsAbove(page) {
  const parts = page.split('/').filter(Boolean).slice(0, -1)
  return Array.from({ length: parts.length + 1 }, (_, i) => `/${parts.slice(0, i).map((p) => `${p}/`).join('')}layout`)
}

/** `{route: KB}` for each page route of the build in `distDir`. */
export function measure(distDir) {
  const { pages } = JSON.parse(readFileSync(path.join(distDir, 'app-build-manifest.json'), 'utf8'))
  const sizes = {}
  for (const page of Object.keys(pages).filter((key) => key.endsWith('/page'))) {
    const files = [page, ...layoutsAbove(page)].flatMap((key) => pages[key] ?? [])
    const js = [...new Set(files.filter((file) => file.endsWith('.js')))]
    sizes[page] = js.reduce((kb, file) => kb + gzipSync(readFileSync(path.join(distDir, file))).length / 1024, 0)
  }
  return sizes
}

/** The routes over `limit` KB. */
export function overBudget(sizes, limit = LIMIT_KB) {
  return Object.entries(sizes).filter(([, kb]) => kb > limit).map(([route]) => route)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = process.env.NEXT_DIST_DIR ?? '.next'
  if (!existsSync(path.join(dist, 'app-build-manifest.json'))) {
    console.error(`no build in ${dist}: run next build first`)
    process.exit(1)
  }
  const sizes = measure(dist)
  for (const [route, kb] of Object.entries(sizes).sort()) {
    console.log(`${kb > LIMIT_KB ? 'OVER' : '  ok'}  ${kb.toFixed(1).padStart(7)} KB  ${route}`)
  }
  const over = overBudget(sizes)
  if (over.length) {
    console.error(`over the ${LIMIT_KB} KB budget: ${over.join(', ')}`)
    process.exit(1)
  }
  console.log(`every route within ${LIMIT_KB} KB gzipped`)
}
