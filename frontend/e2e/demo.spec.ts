/**
 * The demo monitor end to end (frontend-suite task 482; Requirements 5, 10, 18.5, 19.2), on the production build and the
 * Console API over a fixture root built from one recorded run (`scripts/console_demo_root.py`):
 * - the Thesis Engine's runner on recorded bars with ORACLE theses;
 * - the real bridge and risk gate, on a fake MT5 writing the real ledger and account.
 *
 * The same script then plays the runner while the Console is driven: its next cycle, and its answer to a kill.
 * Nothing here reaches a terminal or the trader's files.
 */
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'

import { expect, type Page, test } from '@playwright/test'

const REPO = path.resolve(__dirname, '..', '..')
const ROOT = path.resolve(__dirname, '..', '.e2e-root')
const SCRIPT = path.join(REPO, 'scripts', 'console_demo_root.py')
const PYTHON = process.env.CONSOLE_PYTHON
  ?? path.join(REPO, '.venv', process.platform === 'win32' ? 'Scripts\\python.exe' : 'bin/python')
const OUT = path.join(ROOT, 'data', 'research', 'thesis_engine', 'live')
const LIVE = path.join(ROOT, 'data', 'live')
const AXE = require.resolve('axe-core/axe.min.js')

type Run = { market: string; sent: number; open: number; open_trade: string; open_order: string }

/** The runner's part, played by the fixture script. */
function runner(...args: string[]): string {
  return execFileSync(PYTHON, [SCRIPT, ...args, '--root', ROOT], { cwd: REPO, encoding: 'utf8', timeout: 180_000 })
}

let run: Run

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  test.setTimeout(180_000)
  run = JSON.parse(runner('build').trim().split('\n').at(-1)!)
})

test.afterAll(() => {
  for (const dir of [OUT, LIVE]) {
    for (const name of readdirSync(dir)) rmSync(path.join(dir, name), { force: true, recursive: true })
  }
})

async function axeViolations(page: Page) {
  await page.addScriptTag({ content: readFileSync(AXE, 'utf8') })
  return page.evaluate(async () => {
    // @ts-expect-error axe is injected above
    const result = await window.axe.run(document)
    return result.violations.map((v: { id: string; nodes: { target: string[] }[] }) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  })
}

/** A row naming this ticket as a whole number, not as digits inside a price. */
const ticket = (id: string) => new RegExp(String.raw`(^|\D)${id}(\D|$)`)

const live = (page: Page) => expect(page.getByTestId('stream')).toHaveText('Stream live', { timeout: 10_000 })

test('the recorded run reaches Command, and its age shows it stale', async ({ page }) => {
  expect(run.sent).toBeGreaterThanOrEqual(2)
  expect(run.open).toBe(1)
  await page.goto('/')
  const markets = page.getByRole('region', { name: 'Markets' })
  await expect(markets).toHaveAttribute('data-state', 'STALE')
  await expect(markets.getByRole('row', { name: new RegExp(run.market) })).toContainText('IN TRADE')
  await expect(page.getByTestId('heartbeat')).toHaveAttribute('data-state', 'STALE')
  await expect(page.getByRole('alert', { name: 'Runner' })).toContainText(/the runner's status is stale/i)
  await expect(page.getByTestId('source')).toContainText(/ORACLE/)
})

test('the runner\'s next cycle reaches the screen within a second, through the proxy', async ({ page }) => {
  await page.goto('/')
  await live(page)
  runner('cycle', '--market', run.market, '--why', 'demo: the next cycle')    // returns once the file is written
  const written = Date.now()
  const markets = page.getByRole('region', { name: 'Markets' })
  await expect(markets.getByRole('row', { name: new RegExp(run.market) })).toContainText('demo: the next cycle',
    { timeout: 1_000 })
  expect(Date.now() - written).toBeLessThan(1_000)
  await expect(markets).toHaveAttribute('data-state', 'OK')
  await expect(page.getByTestId('heartbeat')).toHaveAttribute('data-state', 'OK')
  expect(await axeViolations(page)).toEqual([])
})

test('Hands: the bridge sent each order once, and the broker holds the open trade beside its paper', async ({ page }) => {
  await page.goto('/hands')
  const trades = page.getByRole('region', { name: 'Broker trades' })
  await expect(trades).toHaveAttribute('data-state', 'OK')
  await expect(trades.getByRole('row', { name: ticket(run.open_trade) })).toContainText('OPEN')
  const bridge = page.getByRole('region', { name: 'Bridge decisions' })
  await expect(bridge.getByRole('row').filter({ hasText: 'SENT' })).toHaveCount(run.sent)
  await expect(page.getByRole('region', { name: 'Account' })).toHaveAttribute('data-state', 'OK')
  expect(await axeViolations(page)).toEqual([])
})

test('the Journal follows the open trade from its thesis to its fill', async ({ page }) => {
  await page.goto(`/journal?order=${run.open_order}`)
  const chain = page.getByRole('region', { name: /Chain/ })
  await expect(chain.getByRole('listitem')).toHaveCount(5)
  await expect(chain).toContainText('bridge: SENT')
  await expect(chain).toContainText(`ticket ${run.open_trade}`)
  await expect(chain).toContainText('Outcome: open')
  expect(await axeViolations(page)).toEqual([])
})

test('a kill: unanswered, the Console says so after 15 s; the runner\'s late answer closes the trade', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/')
  await live(page)
  await page.getByRole('button', { name: 'Kill', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Kill switch' })
  await expect(dialog).toContainText(`close ${run.market}`)
  await dialog.getByRole('button', { name: 'Kill now' }).click()
  const phase = page.getByTestId('control-phase')
  await expect(phase).toContainText('KILL requested')
  await expect(phase).toContainText('No answer from the runner in 15 s', { timeout: 20_000 })
  const ack = JSON.parse(runner('obey').trim().split('\n').at(-1)!)                 // the runner wakes and obeys
  expect(ack.closed.map((c: { trade_id: string }) => c.trade_id)).toEqual([run.open_trade])
  await expect(phase).toContainText('KILL done by the runner', { timeout: 5_000 })
  await expect(page.getByRole('region', { name: 'Halted' })).toContainText('nothing is sent')
  expect(await axeViolations(page)).toEqual([])
  await page.goto('/hands')
  await expect(page.getByRole('region', { name: 'Broker trades' }).getByRole('row', { name: ticket(run.open_trade) }))
    .toContainText('CLOSED')
})
