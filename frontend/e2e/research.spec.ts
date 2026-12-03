/**
 * Research in a real browser (frontend-suite task 491, Requirements 13.1-13.4, 6.8), on the production build and the
 * Console API over the demo root (`scripts/console_demo_root.py`), whose two backtest runs were written by the
 * backtester's own `write_run` (the suite's scripted summary) with journals of the recorded walk's own trades:
 * - the runs table, each run's net R per trade against flat;
 * - a run's page: its equity in R drawn, its R distribution, its breakdowns and its thirty trades;
 * - a trade opening on the chart at its fill, with its marks;
 * - two runs compared, and the hypotheses saying there are none in this root.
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

let runs: string[]

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  test.setTimeout(180_000)
  const out = execFileSync(PYTHON, [path.join(REPO, 'scripts', 'console_demo_root.py'), 'build', '--root', ROOT],
                           { cwd: REPO, encoding: 'utf8', timeout: 180_000 })
  runs = JSON.parse(out.trim().split('\n').at(-1)!).runs
})

test.afterAll(() => {
  for (const dir of [path.join(ROOT, 'data', 'research', 'thesis_engine', 'live'), path.join(ROOT, 'data', 'live')]) {
    for (const name of readdirSync(dir)) rmSync(path.join(dir, name), { force: true, recursive: true })
  }
  for (const dir of ['research/snapshots', 'backtests']) rmSync(path.join(ROOT, 'data', dir), { force: true, recursive: true })
})

async function axeViolations(page: Page) {
  await page.addScriptTag({ content: readFileSync(AXE, 'utf8') })
  return page.evaluate(async () => {
    // @ts-expect-error axe is injected above
    const result = await window.axe.run(document)
    return result.violations.map((v: { id: string; nodes: { target: string[] }[] }) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  })
}

test('the runs, a run with its equity, distribution, breakdowns and trades, and a trade on the chart', async ({ page }) => {
  await page.goto('/research')
  const table = page.getByRole('table', { name: 'Backtest runs' })
  await expect(table.getByRole('row')).toHaveCount(3, { timeout: 15_000 })               // the header and two runs
  await expect(table.getByRole('row').nth(1)).toContainText('min_rr_5')                  // newest first
  expect(await axeViolations(page)).toEqual([])

  await table.getByRole('link', { name: 'base' }).click()
  await expect(page).toHaveURL(new RegExp(`/research/runs/${runs[0]}$`))
  await expect(page.getByRole('heading', { level: 1, name: 'Run · base' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Net R per trade' })).toContainText(/trades · win rate/)
  const equity = page.getByRole('figure', { name: 'Equity in R' })
  await expect(equity.locator('canvas').first()).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('+15.00R over 30 closed trades; the deepest drawdown 1.00R.')).toBeVisible()
  await expect(page.getByRole('img', { name: /^R per trade: 30 trades, 15 at or below 0R, 15 above/ })).toBeVisible()
  await expect(page.getByRole('table', { name: 'By instrument' })).toBeVisible()
  const trades = page.getByRole('table', { name: 'Trades' })
  await expect(trades.getByRole('row')).toHaveCount(31)
  expect(await axeViolations(page)).toEqual([])

  await trades.getByRole('link', { name: 'Open sim-000000 on the chart' }).click()
  await expect(page).toHaveURL(new RegExp(`/charts/EURUSD\\?tf=M15&at=.+&run=${runs[0]}&trade=sim-000000`))
  await expect(page.getByTestId('chart')).toHaveAttribute('data-render-ms', /\d/, { timeout: 30_000 })
  await expect(page.getByRole('checkbox', { name: 'Backtest trade' })).toBeChecked()
  await page.getByRole('button', { name: 'Markers as a table' }).click()
  const marks = page.getByRole('table', { name: 'Markers' })
  await expect(marks.getByRole('row').filter({ hasText: 'Backtest trade' }).filter({ hasText: /^.*fill 1\.\d+/ })).toHaveCount(1)
  await expect(marks.getByRole('row').filter({ hasText: 'exit TP +2.00R' })).toHaveCount(1)
})

test('two runs compared, and no hypotheses in this root', async ({ page }) => {
  await page.goto('/research')
  await page.getByRole('checkbox', { name: /^Compare base/ }).check()
  await page.getByRole('checkbox', { name: /^Compare min_rr_5/ }).check()
  await page.getByRole('link', { name: 'Compare the two runs' }).click()
  await expect(page).toHaveURL(new RegExp(`/research/compare\\?a=${runs[0]}&b=${runs[1]}`))
  await expect(page.getByRole('table', { name: 'Two runs' })).toBeVisible({ timeout: 15_000 })
  const difference = page.getByRole('region', { name: 'The difference' })
  await expect(difference).toContainText('min_rr_5 less base')
  await expect(difference).toContainText(/n=30/)
  await expect(difference).toContainText(/no difference 0\.00R/)
  await expect(difference).toContainText('What differs: the variant, the engine.')
  expect(await axeViolations(page)).toEqual([])

  await page.getByRole('navigation', { name: 'Research' }).getByRole('link', { name: 'Hypotheses' }).click()
  await expect(page).toHaveURL(/\/research\/hypotheses$/)
  await expect(page.getByText(/no hypotheses yet/)).toBeVisible({ timeout: 15_000 })
  expect(await axeViolations(page)).toEqual([])
})
