/**
 * The Scorecard in a real browser (frontend-suite task 489, Requirements 12.1-12.5, 2.3, 2.4, 2.6), on the production
 * build and the Console API over the demo root (`scripts/console_demo_root.py`):
 * - the five parts in order, each "n too small" with its count and what writes the ones with nothing;
 * - V1 on the demo: its closed trade's R from the ledger's exit (task 497), too few for a number, its paper copy too;
 * - the demo account's equity drawn by Lightweight Charts from the account's snapshots, each day's close listed;
 * - the road with no `road.toml` in the root: no stage has a bar;
 * - Noculus in the rail, opening in its own tab, and its summary saying the root has no blind practice yet.
 * axe passes every rule in every theme.
 */
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'

import { expect, type Page, test } from '@playwright/test'

const REPO = path.resolve(__dirname, '..', '..')
const ROOT = path.resolve(__dirname, '..', '.e2e-root')
const PYTHON = process.env.CONSOLE_PYTHON
  ?? path.join(REPO, '.venv', process.platform === 'win32' ? 'Scripts\\python.exe' : 'bin/python')
const AXE = require.resolve('axe-core/axe.min.js')

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  test.setTimeout(180_000)
  execFileSync(PYTHON, [path.join(REPO, 'scripts', 'console_demo_root.py'), 'build', '--root', ROOT],
               { cwd: REPO, encoding: 'utf8', timeout: 180_000 })
})

test.afterAll(() => {
  for (const dir of [path.join(ROOT, 'data', 'research', 'thesis_engine', 'live'), path.join(ROOT, 'data', 'live')]) {
    for (const name of readdirSync(dir)) rmSync(path.join(dir, name), { force: true, recursive: true })
  }
  rmSync(path.join(ROOT, 'data', 'research', 'snapshots'), { force: true, recursive: true })
})

async function axeViolations(page: Page) {
  await page.addScriptTag({ content: readFileSync(AXE, 'utf8') })
  return page.evaluate(async () => {
    // @ts-expect-error axe is injected above
    const result = await window.axe.run(document)
    return result.violations.map((v: { id: string; nodes: { target: string[] }[] }) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  })
}

const part = (page: Page, name: string) => page.getByRole('listitem', { name: new RegExp(`^${name}`) })

test('each part against its null, the equity from the snapshots, and the road without its file', async ({ page }) => {
  await page.goto('/scorecard')
  const parts = page.getByRole('list', { name: 'Each part against its null' })
  await expect(parts.getByRole('listitem')).toHaveCount(5, { timeout: 15_000 })
  await expect(part(page, 'Your weekly calls')).toContainText('no calls yet: make one in the Compass')
  await expect(part(page, 'AlgoMindDIS side')).toContainText('UNVALIDATED')
  const demo = part(page, 'V1 on the demo')
  await expect(demo).toContainText('n too small (1 of 30)')                       // its one closed trade has its R
  await expect(demo).not.toContainText('without a result')
  await expect(demo).toContainText(/the paper copy: n too small \(\d+ of 30\)/)
  await expect(page.getByTestId('learning')).toHaveText('The learning loop is off: no part beats its null yet.')

  const account = page.getByRole('region', { name: 'Demo account' })
  const chart = account.getByRole('figure', { name: 'Demo account equity' })
  await expect(chart.locator('canvas').first()).toBeVisible({ timeout: 15_000 })
  // The run starts at 00:00 UTC on Monday 24 January: 19:00 on the Sunday in New York, Monday's trading day.
  await expect(account).toContainText(/Equity \$[\d,]+\.\d\d at Wed 26 Jan 07:00 NY, from \$10,000\.00 at Sun 23 Jan 19:00 NY; 3 closed days\./)
  // The run stopped at 07:00 on the 26th: that day's last snapshot says its time, not 17:00.
  await expect(account.getByRole('table', { name: "Each day's close" }).getByRole('row').nth(1)).toContainText('Wed 26 Jan 202207:00')

  const road = page.getByRole('list', { name: 'Road to real money' })
  await expect(road.getByRole('listitem')).toHaveCount(4)
  await expect(road.getByRole('listitem').first()).toContainText('no pre-registered bar yet')
  await expect(page.getByText('from config/research/road.toml: not written yet, so no stage has a bar')).toBeVisible()

  // Noculus stays the blind tool: the rail opens it in its own tab; its summary here says the root has no practice yet.
  const noculus = page.getByRole('navigation', { name: 'Screens' }).getByRole('link', { name: /^Noculus/ })
  await expect(noculus).toHaveAttribute('href', 'http://127.0.0.1:8765')
  await expect(noculus).toHaveAttribute('target', '_blank')
  await expect(page.getByRole('region', { name: 'Blind practice in Noculus' }))
    .toContainText('no blind reads or weekly calls yet: make them in Noculus (http://127.0.0.1:8765)')
})

for (const theme of ['dark', 'light', 'solarized'] as const) {
  test(`axe passes every rule on the Scorecard, ${theme}`, async ({ page }) => {
    if (theme === 'solarized') await page.addInitScript(() => localStorage.setItem('ait-theme', 'solarized'))
    else await page.emulateMedia({ colorScheme: theme })
    await page.goto('/scorecard')
    await expect(page.getByRole('list', { name: 'Road to real money' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('figure', { name: 'Demo account equity' }).locator('canvas').first()).toBeVisible()
    expect(await axeViolations(page)).toEqual([])
  })
}
