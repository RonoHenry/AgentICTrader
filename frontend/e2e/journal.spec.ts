/**
 * The Journal in a real browser (frontend-suite task 480, Requirement 11), on the production build and the Console API
 * over the fixture root: a machine journal, the bridge and the ledger become one timeline; the chain runs from the
 * thesis to the exit; the filters live in the URL; the CSV downloads the filter; a new record arrives by the stream;
 * the chart opens at the entry's time. axe passes every rule.
 */
import { appendFileSync, readFileSync } from 'node:fs'

import { expect, type Page, test } from '@playwright/test'

import { JOURNAL, rec, removeFixtures, TH, writeFixtures } from './journal-fixtures'

const AXE = require.resolve('axe-core/axe.min.js')

test.beforeEach(writeFixtures)
test.afterEach(removeFixtures)

const entries = (page: Page) => page.getByRole('list', { name: 'Journal entries' })

async function axeViolations(page: Page) {
  await page.addScriptTag({ content: readFileSync(AXE, 'utf8') })
  return page.evaluate(async () => {
    // @ts-expect-error axe is injected above
    const result = await window.axe.run(document)
    return result.violations.map((v: { id: string; nodes: { target: string[] }[] }) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  })
}

test('the machine, the bridge and the broker in one timeline, and a trade\'s chain from thesis to exit', async ({ page }) => {
  await page.goto('/journal')
  await expect(page.getByTestId('stream')).toHaveText('Stream live', { timeout: 10_000 })
  await expect(entries(page).getByRole('button', { name: /SENT → trade 555/ })).toBeVisible()
  await expect(entries(page).getByRole('button', { name: /MT5 filled at 2690\.4/ })).toBeVisible()
  await entries(page).getByRole('button', { name: /paper exit TP/ }).click()
  await expect(page).toHaveURL(/entry=/)
  const chain = page.getByRole('region', { name: /Chain/ })
  await expect(chain.getByRole('listitem')).toHaveCount(6)
  await expect(chain).toContainText('hand: swept the Asia low at 2685.2')
  await expect(chain).toContainText('MT5 filled at 2690.4, ticket 555')
  await expect(chain).toContainText('TP +2.10R')
  await page.reload()                                                       // the URL keeps the entry picked
  await expect(page.getByRole('region', { name: /Chain/ }).getByRole('listitem')).toHaveCount(6)
  expect(await axeViolations(page)).toEqual([])
})

test('the filters live in the URL, and the CSV downloads the filter', async ({ page }) => {
  await page.goto('/journal')
  await expect(page.getByTestId('stream')).toHaveText('Stream live', { timeout: 10_000 })       // hydrated
  await page.getByRole('checkbox', { name: 'Bridge' }).check()
  await expect(page).toHaveURL(/kind=bridge/)
  await expect(entries(page).getByRole('listitem')).toHaveCount(1)
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Export CSV' }).click()
  const file = await (await download).path()
  const rows = readFileSync(file, 'utf8').trim().split('\n')
  expect(rows[0]).toBe('at,at_ny,market,kind,title,detail,thesis_id,order_id,trade_id')
  expect(rows).toHaveLength(2)
  expect(rows[1]).toContain('SENT → trade 555')
})

test('a record the runner writes arrives by the stream', async ({ page }) => {
  await page.goto('/journal?market=XAUUSD&kind=transition')
  await expect(page.getByTestId('stream')).toHaveText('Stream live', { timeout: 10_000 })
  await expect(entries(page).getByRole('listitem')).toHaveCount(5)
  appendFileSync(JOURNAL, `${rec('transition', { market: 'XAUUSD', frm: 'SPENT', to: 'THESIS', reason: 'a new trading day',
    frame: 'M1', thesis_id: TH, level_id: null, pool: null, order_id: null }, { t: '2026-12-02T05:00:00Z' })}\n`)
  await expect(entries(page).getByRole('button', { name: /a new trading day/ })).toBeVisible({ timeout: 5_000 })
})

test('an entry opens the chart at its time', async ({ page }) => {
  await page.goto('/journal?order=o1')
  const open = page.getByRole('link', { name: 'Open on chart' })
  await expect(open).toHaveAttribute('href', /^\/charts\/XAUUSD\?at=2026-12-01T14%3A00%3A00Z&order=o1$/)
  await open.click()
  await expect(page).toHaveURL(/\/charts\/XAUUSD\?at=/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Charts · XAUUSD')
})
