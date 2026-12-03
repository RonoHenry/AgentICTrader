/**
 * Settings in a real browser (frontend-suite task 493, Requirements 16.1-16.6), on the production build and the
 * Console API over the fixture root: each choice applies at once and survives a reload (the theme and the density
 * before the first paint), the clock follows the zone while the trading day stays New York's, and the API's address,
 * version and data root are shown read only. axe passes every rule.
 */
import { readFileSync } from 'node:fs'

import { expect, type Page, test } from '@playwright/test'

const AXE = require.resolve('axe-core/axe.min.js')

async function axeViolations(page: Page) {
  await page.addScriptTag({ content: readFileSync(AXE, 'utf8') })
  return page.evaluate(async () => {
    // @ts-expect-error axe is injected above
    const result = await window.axe.run(document)
    return result.violations.map((v: { id: string; nodes: { target: string[] }[] }) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  })
}

test('each choice applies at once and survives a reload', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  await page.getByRole('radio', { name: 'Light' }).check()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.getByRole('combobox', { name: 'Theme' })).toHaveValue('light')         // the top bar follows
  await page.getByRole('radio', { name: 'Compact' }).check()
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact')
  await page.getByRole('radio', { name: 'UTC' }).check()
  await expect(page.getByTestId('clock')).toContainText(' UTC')
  await expect(page.getByTestId('clock')).toContainText('trading day')
  await page.getByRole('radio', { name: 'Mono' }).check()

  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact')
  await expect(page.getByRole('radio', { name: 'UTC' })).toBeChecked()
  await expect(page.getByRole('radio', { name: 'Mono' })).toBeChecked()
  await expect(page.getByTestId('clock')).toContainText(' UTC')
  expect(await axeViolations(page)).toEqual([])
})

test("the Console API's address, version and data root, read only", async ({ page }) => {
  await page.goto('/settings')
  const api = page.getByRole('region', { name: 'The Console API' })
  await expect(api).toContainText('http://127.0.0.1:8799')
  await expect(api).toContainText('.e2e-root')
  await expect(api.getByRole('textbox')).toHaveCount(0)
  expect(await axeViolations(page)).toEqual([])
})
