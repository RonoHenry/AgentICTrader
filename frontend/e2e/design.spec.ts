/**
 * The style guide is a development page only (frontend-suite Requirements 2.2, 17.5): the production build has no
 * /design route, so its made-up samples never ship. The fonts and tokens reach the page (Requirement 17.3).
 */
import { expect, test } from '@playwright/test'

test('the production build has no style guide', async ({ request }) => {
  expect((await request.get('/design')).status()).toBe(404)
})

// A custom property reads back as written, and the production CSS is minified (#FFFFFF becomes #FFF): expand it.
const expand = (v: string) => (/^#[0-9A-F]{3}$/.test(v) ? `#${[...v.slice(1)].map((c) => c + c).join('')}` : v)
const read = async (page: import('@playwright/test').Page, names: string[]) => (await page.locator('html').evaluate(
  (el, vars) => vars.map((v) => getComputedStyle(el).getPropertyValue(v).trim().toUpperCase()), names)).map(expand)

test('the page carries the self-hosted faces', async ({ page }) => {
  await page.goto('/')
  expect((await read(page, ['--font-inter', '--font-mono', '--font-voice'])).every((v) => v.length > 0)).toBe(true)
  const loaded = await page.evaluate(async () => { await document.fonts.ready; return document.fonts.size })
  expect(loaded).toBeGreaterThanOrEqual(3)
})

test('with no theme chosen the system picks dark or light (Requirement 16.1)', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  expect(await read(page, ['--panel'])).toEqual(['#111927'])
  await page.emulateMedia({ colorScheme: 'light' })
  expect(await read(page, ['--panel'])).toEqual(['#FFFFFF'])
})
