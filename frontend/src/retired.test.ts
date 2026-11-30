// @vitest-environment node
/**
 * The old dashboard retires (frontend-suite task 481, Requirement 23): one frontend, not two. Its pages, components,
 * hooks and the older scaffold are gone, nothing imports them, every runtime dependency left is used, and Docker no
 * longer builds a frontend (the Console runs on this machine beside the runner and its API, Requirement 21.3).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const REPO = path.resolve(FRONTEND, '..')

const REMOVED = [
  'src/app/legacy', 'src/components', 'src/hooks', 'src/lib/api.ts', 'src/types',
  'src/App.js', 'src/index.js', 'src/api/api.js', 'src/redux', 'src/styles', 'src/assets',
  'public/index.html', 'public/manifest.json', 'Dockerfile', '.dockerignore',
]
const GONE_IMPORTS = [/^@\/components\//, /^@\/hooks\//, /^@\/lib\/api$/, /^@\/types$/, /^socket\.io-client$/, /^recharts$/,
  /redux/, /^react-router/]

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) return sources(full)
    return /\.(ts|tsx|js|jsx|mjs)$/.test(name) ? [full] : []
  })
}

const IMPORT = /(?:from\s+|import\s*\(\s*|import\s+|require\(\s*)['"]([^'"]+)['"]/g
function imports(file: string): string[] {
  return [...readFileSync(file, 'utf8').matchAll(IMPORT)].map((m) => m[1])
}

const files = [...sources(path.join(FRONTEND, 'src')), ...sources(path.join(FRONTEND, 'e2e')),
  ...sources(path.join(FRONTEND, 'scripts'))]

describe('the old dashboard', () => {
  it('is gone: its pages, components, hooks and the older scaffold', () => {
    expect(REMOVED.filter((p) => existsSync(path.join(FRONTEND, p)))).toEqual([])
  })

  it('is imported by nothing', () => {
    const found = files.flatMap((f) => imports(f).filter((spec) => GONE_IMPORTS.some((re) => re.test(spec)))
      .map((spec) => `${path.relative(FRONTEND, f)}: ${spec}`))
    expect(found).toEqual([])
  })

  it('took its packages with it: every runtime dependency left is used', () => {
    const pkg = JSON.parse(readFileSync(path.join(FRONTEND, 'package.json'), 'utf8'))
    const deps = Object.keys(pkg.dependencies ?? {})
    expect(deps).not.toContain('socket.io-client')
    expect(deps).not.toContain('recharts')
    const used = new Set(files.flatMap(imports).map((spec) => spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]))
    const framework = new Set(['next', 'react', 'react-dom'])
    expect(deps.filter((d) => !framework.has(d) && !used.has(d))).toEqual([])
  })

  it('is served by nothing: Docker builds no frontend', () => {
    const compose = readFileSync(path.join(REPO, 'docker', 'docker-compose.yml'), 'utf8')
    expect(compose).not.toMatch(/^ {2}frontend:/m)
    expect(compose).not.toMatch(/context:\s*\.\.\/frontend/)
  })
})
