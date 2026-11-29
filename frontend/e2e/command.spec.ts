/**
 * The Command screen in a real browser (frontend-suite task 477, Requirement 4), on the production build and the
 * Console API over the fixture root: a runner's status becomes the markets, the alerts and the loop; a root with no
 * calendar says how to import one; axe passes every rule in every theme.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { expect, type Page, test } from '@playwright/test'

const STATUS = path.resolve(__dirname, '..', '.e2e-root', 'data', 'research', 'thesis_engine', 'live', 'status.json')
const AXE = require.resolve('axe-core/axe.min.js')
const ns = (iso: string) => BigInt(Date.parse(iso)) * BigInt(1_000_000)

function writeStatus() {
  const at = new Date().toISOString()
  const t = ns(at).toString()
  writeFileSync(STATUS, `{"at": "${at}", "source": "CALL", "validated": true, "every": 60, "broker_sync": [], "markets": [
    {"market": "XAUUSD", "state": "ARMED", "why": "M1 CISD after the Asia-low sweep", "trades": [],
     "theses": [["BULLISH", 2712.4, 2655.0, ${t}, ${t}]],
     "new": [[${t}, "AT_LEVEL", "ARMED", "M1 CISD after the Asia-low sweep"]],
     "last": [${t}, "AT_LEVEL", "ARMED", "M1 CISD after the Asia-low sweep"]},
    {"market": "GBPUSD", "state": "FLAT", "why": "no call live: with no thesis nothing runs", "new": [], "trades": [], "last": null}]}`)
}

test.afterEach(() => rmSync(STATUS, { force: true }))

async function axeViolations(page: Page) {
  await page.addScriptTag({ content: readFileSync(AXE, 'utf8') })
  return page.evaluate(async () => {
    // @ts-expect-error axe is injected above
    const result = await window.axe.run(document)
    return result.violations.map((v: { id: string; nodes: { target: string[] }[] }) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  })
}

test('a runner\'s status becomes the markets, the alerts and the loop', async ({ page }) => {
  writeStatus()
  await page.goto('/')
  const markets = page.getByRole('region', { name: 'Markets' })
  await expect(markets).toHaveAttribute('data-state', 'OK')
  await expect(markets.getByRole('row', { name: /XAUUSD/ })).toContainText('ARMED')
  await expect(markets.getByRole('row', { name: /GBPUSD/ })).toContainText('no call live: with no thesis nothing runs')
  await expect(page.getByRole('log', { name: 'Alerts' })).toContainText('XAUUSD AT LEVEL → ARMED')
  await expect(page.getByRole('list', { name: 'The loop' })).toContainText('1 of 2 markets with a live call')
})

test('with no calendar the day says how to import one', async ({ page }) => {
  await page.goto('/')
  const day = page.getByRole('region', { name: 'Today (NY)' })
  await expect(day).toHaveAttribute('data-state', 'NO_DATA')
  await expect(day).toContainText('python -m algo_research calendar --import')
})

test('a market\'s row opens its chart', async ({ page }) => {
  writeStatus()
  await page.goto('/')
  await page.getByRole('row', { name: /XAUUSD/ }).click()
  await expect(page).toHaveURL(/\/charts\/XAUUSD$/)
})

for (const theme of ['dark', 'light', 'solarized'] as const) {
  test(`axe passes every rule on Command, ${theme}`, async ({ page }) => {
    if (theme === 'solarized') await page.addInitScript(() => localStorage.setItem('ait-theme', 'solarized'))
    else await page.emulateMedia({ colorScheme: theme })
    writeStatus()
    await page.goto('/')
    await expect(page.getByRole('region', { name: 'Markets' })).toHaveAttribute('data-state', 'OK')
    expect(await axeViolations(page)).toEqual([])
  })
}
