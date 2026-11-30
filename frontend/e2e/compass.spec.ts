/**
 * The Compass in a real browser (frontend-suite task 484, Requirement 7), on the production build and the Console API
 * over the fixture root (no terminal there, so no price). A call saved here is written by ContextBook.put into the
 * root's calls journal. The runner shows it PENDING until its next status holds it.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { expect, type Page, test } from '@playwright/test'

const DATA = path.resolve(__dirname, '..', '.e2e-root', 'data')
const CALLS = path.join(DATA, 'journal', 'context', 'calls.json')
const THESES = path.join(DATA, 'research', 'theses', 'context_theses.json')
const DIS = path.join(DATA, 'research', 'theses', 'dis_theses.json')
const STATUS = path.join(DATA, 'research', 'thesis_engine', 'live', 'status.json')
const AXE = require.resolve('axe-core/axe.min.js')
const ns = (iso: string) => (BigInt(Date.parse(iso)) * BigInt(1_000_000)).toString()

type Week = { week: string; open: boolean; opens: string; closes: string }

test.afterEach(() => { for (const f of [CALLS, THESES, DIS, STATUS]) rmSync(f, { force: true }) })

async function thisWeek(page: Page): Promise<Week> {
  return (await (await page.request.get('/api/calls')).json()).data
}

/** The runner's status, as it writes it (theses as tuples, times in nanoseconds), at ``at``. */
function writeStatus(at: string, theses: string = '[]') {
  writeFileSync(STATUS, `{"at": "${at}", "source": "CALL", "validated": true, "every": 60, "broker_sync": [], "markets": [
    {"market": "XAUUSD", "state": "THESIS", "why": "a call", "new": [], "trades": [], "last": null, "theses": ${theses}}]}`)
}

const row = (page: Page, market: string) => page.getByRole('row', { name: new RegExp(`^${market}`) })

async function axeViolations(page: Page) {
  await page.addScriptTag({ content: readFileSync(AXE, 'utf8') })
  return page.evaluate(async () => {
    // @ts-expect-error axe is injected above
    const result = await window.axe.run(document)
    return result.violations.map((v: { id: string; nodes: { target: string[] }[] }) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  })
}

test('a call saved in the Compass reaches the calls journal, PENDING until the runner holds it', async ({ page }) => {
  await page.goto('/compass')
  await expect(page.getByTestId('stream')).toHaveText('Stream live', { timeout: 10_000 })
  const week = await thisWeek(page)
  writeStatus(new Date(Date.now() - 60_000).toISOString())                    // the runner's last cycle, before the save
  mkdirSync(path.dirname(DIS), { recursive: true })
  writeFileSync(DIS, JSON.stringify({ XAUUSD: Object.fromEntries([0, 1, 2, 3, 4].map((k) => {
    const d = new Date(`${week.week}T12:00:00Z`)
    d.setUTCDate(d.getUTCDate() + k)
    return [d.toISOString().slice(0, 10), { side: 'BEARISH', draw: 2600, protected: 2750, since: week.opens }]
  })) }))

  const gold = row(page, 'XAUUSD')
  await expect(gold).toContainText('hidden until yours is saved')
  await expect(page.getByRole('region', { name: 'History' })).toContainText('no calls yet')
  await gold.getByText('Bullish').click()
  await gold.getByRole('textbox', { name: 'XAUUSD draw' }).fill('2712.4')
  await gold.getByRole('textbox', { name: 'XAUUSD protected' }).fill('2655')
  const from = week.open ? 'from its next cycle' : 'from the week\'s open'
  await expect(page.getByText(`The runner will trade only BULLISH on XAUUSD ${from}`)).toBeVisible()
  await page.getByRole('button', { name: 'Save XAUUSD' }).click()
  await expect(page.getByRole('status', { name: 'XAUUSD' })).toContainText('Saved.')

  const saved = JSON.parse(readFileSync(CALLS, 'utf8'))
  expect(saved).toHaveLength(1)
  expect(saved[0]).toMatchObject({ instrument: 'XAUUSD', week: week.week, side: 'BULLISH', draw: 2712.4, protected: 2655 })
  await expect(gold).toContainText(week.open ? 'PENDING' : 'from the open')
  await expect(gold).toContainText('UNVALIDATED')                             // the others, once yours is saved
  await expect(gold).toContainText('BEARISH')

  // The runner's next cycle holds the call: the stream brings it, and the row says so.
  const call = (await (await page.request.get('/api/calls')).json()).data.rows.find((r: { market: string }) => r.market === 'XAUUSD').call
  writeStatus(new Date().toISOString(), `[["BULLISH", 2712.4, 2655.0, ${ns(call.since)}, ${ns(week.closes)}]]`)
  await expect(gold).toContainText('in the runner', { timeout: 5_000 })
  expect(await axeViolations(page)).toEqual([])
})

test('a broken rule shows before the save, and nothing is written', async ({ page }) => {
  await page.goto('/compass')
  await expect(page.getByTestId('stream')).toHaveText('Stream live', { timeout: 10_000 })
  const euro = row(page, 'EURUSD')
  await euro.getByText('Bearish').click()
  await euro.getByRole('textbox', { name: 'EURUSD draw' }).fill('1.0577')
  await euro.getByRole('textbox', { name: 'EURUSD protected' }).fill('1.0412')
  await expect(page.getByRole('alert', { name: 'EURUSD' })).toContainText("a BEARISH call's protected level must be above its draw")
  await expect(page.getByRole('button', { name: 'Save EURUSD' })).toBeDisabled()
  expect(() => readFileSync(CALLS)).toThrow()
})
