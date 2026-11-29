// @vitest-environment node
/**
 * The tokens (frontend-suite Requirements 17.1, 18.1): every theme defines every token, and in every theme every text
 * token reads at 4.5:1 and every interface token at 3:1 on every surface. The TradingView chart's scope is checked
 * the same way on its own surfaces.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { composite, contrast, parseColour, type RGB } from './contrast'
import { ALL_TOKENS, CHART, INTERFACE, SOFT, SURFACES, TEXT, THEMES } from './tokens'

type Block = { selector: string; media: string | null; decls: Record<string, string> }

/** The CSS's blocks with their custom properties; enough of a parser for tokens.css. */
function blocks(css: string): Block[] {
  const out: Block[] = []
  const stack: string[] = []
  let buffer = ''
  for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (ch === '{') {
      stack.push(buffer.trim())
      buffer = ''
    } else if (ch === '}') {
      const selector = stack.pop() ?? ''
      const decls = Object.fromEntries([...buffer.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))
      out.push({ selector, media: stack.find((s) => s.startsWith('@media')) ?? null, decls })
      buffer = ''
    } else {
      buffer += ch
    }
  }
  return out
}

const css = readFileSync(path.join(__dirname, 'tokens.css'), 'utf8')
const all = blocks(css)

function block(selector: string, media: string | null = null): Record<string, string> {
  const norm = (s: string) => s.replace(/\s+/g, ' ')
  const found = all.find((b) => norm(b.selector) === norm(selector) && b.media === media)
  if (!found) throw new Error(`tokens.css has no block ${selector}${media ? ` in ${media}` : ''}`)
  return found.decls
}

const theme: Record<string, Record<string, string>> = {
  dark: block(':root, [data-theme="dark"]'),
  light: block('[data-theme="light"]'),
  solarized: block('[data-theme="solarized"]'),
}
const chart = block('[data-chart="tv"]')

function rgb(tokens: Record<string, string>, name: string): RGB {
  const parsed = parseColour(tokens[name] ?? '')
  if (!parsed || parsed.alpha !== 1) throw new Error(`--${name} is not an opaque colour: ${tokens[name]}`)
  return parsed.rgb
}

function failures(tokens: Record<string, string>, fg: readonly string[], bg: readonly string[], min: number): string[] {
  return fg.flatMap((f) => bg.map((b) => [f, b, contrast(rgb(tokens, f), rgb(tokens, b))] as const))
    .filter(([, , ratio]) => ratio < min).map(([f, b, ratio]) => `--${f} on --${b} = ${ratio.toFixed(2)}`)
}

describe('the tokens', () => {
  it.each(THEMES)('%s defines every token', (name) => {
    expect(ALL_TOKENS.filter((t) => !(t in theme[name]))).toEqual([])
  })

  it('the system default is the light theme when the system asks for light, unchanged', () => {
    expect(block(':root:not([data-theme])', '@media (prefers-color-scheme: light)')).toEqual(theme.light)
  })

  it.each(THEMES)('%s: text reads at 4.5:1 on every surface', (name) => {
    expect(failures(theme[name], TEXT, SURFACES, 4.5)).toEqual([])
  })

  it.each(THEMES)('%s: interface parts read at 3:1 on every surface', (name) => {
    expect(failures(theme[name], INTERFACE, SURFACES, 3)).toEqual([])
  })

  it.each(THEMES)('%s: a tag\'s text reads at 4.5:1 on its soft fill, on every surface', (name) => {
    const t = theme[name]
    const bad = SOFT.flatMap((soft) => SURFACES.map((surface) => {
      const fill = composite(parseColour(t[soft])!, rgb(t, surface))
      return [soft, surface, contrast(rgb(t, 'ink'), fill)] as const
    })).filter(([, , ratio]) => ratio < 4.5).map(([s, b, r]) => `--ink on --${s} over --${b} = ${r.toFixed(2)}`)
    expect(bad).toEqual([])
  })

  it.each(THEMES)('%s: the candles stand out from the chart at 3:1', (name) => {
    expect(failures(theme[name], ['c-up-b', 'c-dn-b'], ['panel'], 3)).toEqual([])
  })

  it('the TradingView chart holds under every theme: its own surfaces, text and candles', () => {
    const surfaces = ['panel', 'panel-2']
    expect([...SURFACES.slice(1, 3), ...TEXT, ...INTERFACE, ...CHART].filter((t) => !(t in chart))).toEqual([])
    expect(failures(chart, TEXT, surfaces, 4.5)).toEqual([])
    expect(failures(chart, INTERFACE, surfaces, 3)).toEqual([])
    expect(failures(chart, ['c-up-b', 'c-dn-b'], ['panel'], 3)).toEqual([])
    expect(chart['c-up']).toBe('#089981')
    expect(chart['c-dn']).toBe('#000000')
  })
})

describe('the contrast maths', () => {
  it('matches WCAG: black on white is 21:1, a colour on itself 1:1', () => {
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5)
    expect(contrast([17, 25, 39], [17, 25, 39])).toBe(1)
  })

  it('reads hex and rgba, and composites a translucent fill over its surface', () => {
    expect(parseColour('#0b6bcb')).toEqual({ rgb: [11, 107, 203], alpha: 1 })
    expect(parseColour('#fff')).toEqual({ rgb: [255, 255, 255], alpha: 1 })
    expect(parseColour('rgba(59,139,218,.16)')).toEqual({ rgb: [59, 139, 218], alpha: 0.16 })
    expect(composite({ rgb: [255, 255, 255], alpha: 0.5 }, [0, 0, 0])).toEqual([127.5, 127.5, 127.5])
    expect(parseColour('var(--x)')).toBeNull()
  })
})
