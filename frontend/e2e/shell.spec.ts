/**
 * The shell in a real browser, on the production build and the Console API over the fixture root (frontend-suite
 * task 474): the frame, the stream through the Console's own /api proxy (FE-D3), a runner's status reaching the top
 * bar, the keys, the theme, and axe with every rule (colour contrast included, which jsdom can't measure).
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { expect, type Page, test } from '@playwright/test'

const STATUS = path.resolve(__dirname, '..', '.e2e-root', 'data', 'research', 'thesis_engine', 'live', 'status.json')
const AXE = require.resolve('axe-core/axe.min.js')

test.afterEach(() => rmSync(STATUS, { force: true }))           // the other specs expect no runner

async function axeViolations(page: Page) {
  await page.addScriptTag({ content: readFileSync(AXE, 'utf8') })
  return page.evaluate(async () => {
    // @ts-expect-error axe is injected above
    const result = await window.axe.run(document)
    return result.violations.map((v: { id: string; nodes: { target: string[] }[] }) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  })
}

test('the shell frames the screen: top bar, rail, and a screen that says what it will be', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('banner')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Command' })).toBeVisible()
  await expect(page.getByTestId('heartbeat')).toHaveAttribute('data-state', 'NO_DATA')
  await expect(page.getByRole('region', { name: 'Markets' })).toHaveAttribute('data-state', 'NO_DATA')
})

test('the stream is live through the Console\'s own /api proxy', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('stream')).toHaveText('Stream live', { timeout: 10_000 })
})

test('a status the runner writes reaches the top bar through the stream', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('stream')).toHaveText('Stream live', { timeout: 10_000 })
  writeFileSync(STATUS, JSON.stringify({
    at: new Date().toISOString(), source: 'CALL', validated: true, broker_sync: [],
    markets: [{ market: 'XAUUSD', state: 'FLAT', why: 'no call live: with no thesis nothing runs', new: [], trades: [] }],
  }))
  await expect(page.getByTestId('heartbeat')).toHaveAttribute('data-state', 'OK', { timeout: 5_000 })
  await expect(page.getByTestId('source')).toContainText('your calls')
})

test('the keys open the screens and list themselves', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('main').click()
  await page.keyboard.press('5')
  await expect(page).toHaveURL(/\/hands$/)
  await expect(page.getByText('Hands arrives with task 478.')).toBeVisible()
  await page.keyboard.press('2')
  await expect(page).toHaveURL(/\/charts\/XAUUSD$/)
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: 'Keys' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('a chosen theme holds across a reload, set before the page paints', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('solarized')
  await page.reload({ waitUntil: 'commit' })
  await page.waitForSelector('html[data-theme]', { state: 'attached' })
  expect(await page.locator('html').getAttribute('data-theme')).toBe('solarized')
})

for (const theme of ['dark', 'light', 'solarized'] as const) {
  test(`axe passes every rule on the shell, ${theme}`, async ({ page }) => {
    if (theme === 'solarized') await page.addInitScript(() => localStorage.setItem('ait-theme', 'solarized'))
    else await page.emulateMedia({ colorScheme: theme })
    await page.goto('/hands')
    await expect(page.getByRole('heading', { level: 1, name: 'Hands' })).toBeVisible()
    await expect(page.getByTestId('heartbeat')).toHaveAttribute('data-state', 'NO_DATA')
    expect(await axeViolations(page)).toEqual([])
  })
}
