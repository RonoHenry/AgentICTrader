/**
 * The Map in a real browser (frontend-suite task 487, Requirements 8.1-8.4, 2.5), on the production build and the
 * Console API over the demo root (`scripts/console_demo_root.py`), whose `demo-history` snapshot holds a long walk:
 * the real AlgoMindDIS reads its D1 closes.
 * - the UNVALIDATED band naming H-AE and H-AF, before and after the API answers;
 * - the strip of 60 closes, a change opening its close in the card;
 * - "Open on chart": Charts on D1 at that close, the map layer on and marked UNVALIDATED, its change on the chart.
 * axe passes every rule.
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

let market: string

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  test.setTimeout(180_000)
  const out = execFileSync(PYTHON, [path.join(REPO, 'scripts', 'console_demo_root.py'), 'build', '--root', ROOT],
                           { cwd: REPO, encoding: 'utf8', timeout: 180_000 })
  market = JSON.parse(out.trim().split('\n').at(-1)!).map_market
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

test("AlgoMindDIS's map: unvalidated, the strip, a change's close in the card, and its lines on the chart", async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto(`/map/${market}`)
  const band = page.getByRole('note', { name: 'Unvalidated' })
  await expect(band).toContainText(/UNVALIDATED.*H-AE.*H-AF/)                     // before the API has answered
  const strip = page.getByRole('group', { name: 'D1 closes' })
  await expect(strip.getByRole('button')).toHaveCount(60, { timeout: 30_000 })    // the first build takes seconds
  await expect(band).toContainText('12.4%')                                         // the API's own account of H-AF
  await expect(strip.getByRole('button').last()).toHaveAttribute('aria-pressed', 'true')

  const changes = page.getByRole('table', { name: 'Changes' })
  const established = changes.getByRole('row').filter({ hasText: '→ BULLISH' }).first()
  const day = (await established.getByRole('button').textContent())!.trim()
  await established.getByRole('button').click()
  await expect(page).toHaveURL(/\?at=/)
  const card = page.getByRole('region', { name: `At the close of ${day}` })
  await expect(card.getByTestId('dis-side')).toContainText('BULLISH', { timeout: 15_000 })
  await expect(card.getByTestId('dis-draw')).toContainText(/\d\.\d{5}/)
  await expect(card.getByRole('table', { name: 'Frames' }).getByRole('row')).toHaveCount(4)
  await expect(card.getByTestId('dis-narrative')).toContainText(`${market} at`)
  await expect(strip.getByRole('button')).toHaveCount(60)                          // the strip keeps its window
  await expect(strip.getByRole('button', { name: new RegExp(`^${day}:`) })).toHaveAttribute('aria-pressed', 'true')
  expect(await axeViolations(page)).toEqual([])

  await page.getByRole('link', { name: 'Open on chart' }).click()
  await expect(page).toHaveURL(new RegExp(`/charts/${market}\\?tf=D1&at=.+&map=on`))
  await expect(page.getByTestId('chart')).toHaveAttribute('data-render-ms', /\d/, { timeout: 30_000 })
  await expect(page.getByRole('checkbox', { name: 'Map' })).toBeChecked()
  await expect(page.getByTestId('map-unvalidated')).toContainText('UNVALIDATED')
  await expect(page.locator('#chart-summary')).toContainText(/marks: .*map \(unvalidated\)/, { timeout: 15_000 })
  await page.getByRole('button', { name: 'Markers as a table' }).click()
  await expect(page.getByRole('table', { name: 'Markers' }).getByRole('row').filter({ hasText: 'DIS BULLISH' }).first())
    .toBeVisible()
  expect(await axeViolations(page)).toEqual([])
})

test('a market without enough D1 history says so, still marked unvalidated', async ({ page }) => {
  await page.goto('/map/EURUSD')                                    // the recorded run's few days
  await expect(page.getByRole('note', { name: 'Unvalidated' })).toContainText(/H-AE.*H-AF/)
  await expect(page.getByText(/trading days of EURUSD: AlgoMindDIS needs at least 260/).first()).toBeVisible({ timeout: 30_000 })
  expect(await axeViolations(page)).toEqual([])
})
