// @vitest-environment node
/** The bundle budget (frontend-suite Requirement 19.5): each route's first-load JavaScript, gzipped, within 250 KB. */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { layoutsAbove, LIMIT_KB, measure, overBudget } from './budget.mjs'

function build(pages, files) {
  const dist = mkdtempSync(path.join(tmpdir(), 'budget-'))
  writeFileSync(path.join(dist, 'app-build-manifest.json'), JSON.stringify({ pages }))
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dist, name)), { recursive: true })
    writeFileSync(path.join(dist, name), text)
  }
  return dist
}

describe('the bundle budget', () => {
  it('is 250 KB gzipped', () => {
    expect(LIMIT_KB).toBe(250)
  })

  it('measures each page route by the gzipped size of its JavaScript, each chunk once', () => {
    const dist = build(
      { '/page': ['static/chunks/a.js', 'static/chunks/a.js', 'static/css/x.css'], '/layout': ['static/chunks/a.js'] },
      { 'static/chunks/a.js': 'x'.repeat(10_000), 'static/css/x.css': 'body{}' },
    )
    const sizes = measure(dist)
    expect(Object.keys(sizes)).toEqual(['/page'])          // layouts are counted inside their pages, not alone
    expect(sizes['/page']).toBeGreaterThan(0)
    expect(sizes['/page']).toBeLessThan(1)                  // 10,000 repeated bytes gzip to well under 1 KB
  })

  it('counts the layouts above a page in its first load', () => {
    expect(layoutsAbove('/page')).toEqual(['/layout'])
    expect(layoutsAbove('/(console)/hands/page')).toEqual(['/layout', '/(console)/layout', '/(console)/hands/layout'])
    const random = (n) => Array.from({ length: n }, () => Math.random().toString(36)).join('')   // gzips poorly
    const dist = build(
      { '/hands/page': ['static/chunks/page.js'], '/layout': ['static/chunks/root.js'] },
      { 'static/chunks/page.js': random(2_000), 'static/chunks/root.js': random(2_000) },
    )
    const alone = build({ '/hands/page': ['static/chunks/page.js'] }, { 'static/chunks/page.js': random(2_000) })
    expect(measure(dist)['/hands/page']).toBeGreaterThan(1.5 * measure(alone)['/hands/page'])
  })

  it('names each route over the limit', () => {
    expect(overBudget({ '/a/page': 120, '/b/page': 251 }, 250)).toEqual(['/b/page'])
    expect(overBudget({ '/a/page': 250 }, 250)).toEqual([])
  })
})
