/**
 * The hardening pass (frontend-suite task 495, Requirements 18.1-18.5, 19.1, 19.5), on the production build and the
 * Console API over the demo root (`scripts/console_demo_root.py`): every screen with data in it.
 * - each screen usable within 2 s of navigation (the shell's `console-ready` mark), its data within 2 s too, but the
 *   Map's, whose first answer builds AlgoMindDIS's view (it waits 30 s before it says OFFLINE);
 * - axe on every screen in all three themes;
 * - every screen at 200% zoom (half the CSS width): nothing runs off the side but a table or a chart in its own scroll;
 * - the keyboard-only paths: a call saved in the Compass, a kill pressed.
 * The bundle budgets are `npm run verify`'s; the 8-hour soak is `soak.spec.ts`.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'

import { expect, type Locator, type Page, test } from '@playwright/test'

const REPO = path.resolve(__dirname, '..', '..')
const ROOT = path.resolve(__dirname, '..', '.e2e-root')
const PYTHON = process.env.CONSOLE_PYTHON
  ?? path.join(REPO, '.venv', process.platform === 'win32' ? 'Scripts\\python.exe' : 'bin/python')
const AXE = require.resolve('axe-core/axe.min.js')
const CALLS = path.join(ROOT, 'data', 'journal', 'context', 'calls.json')
const REQUEST = path.join(ROOT, 'data', 'live', 'te_control.json')

const SCREENS = [
  { name: 'Command', path: '/' },
  { name: 'Charts', path: '/charts/EURUSD?tf=M15&at=2022-01-26T08:00:00Z' },
  { name: 'Compass', path: '/compass' },
  { name: 'Map', path: '/map/GBPUSD' },
  { name: 'Hands', path: '/hands' },
  { name: 'Journal', path: '/journal' },
  { name: 'Scorecard', path: '/scorecard' },
  { name: 'Research', path: '/research' },
  { name: 'Settings', path: '/settings' },
] as const

test.beforeAll(async () => {
  test.setTimeout(180_000)
  execFileSync(PYTHON, [path.join(REPO, 'scripts', 'console_demo_root.py'), 'build', '--root', ROOT],
               { cwd: REPO, encoding: 'utf8', timeout: 180_000 })
})

test.afterAll(() => {
  for (const dir of [path.join(ROOT, 'data', 'research', 'thesis_engine', 'live'), path.join(ROOT, 'data', 'live')]) {
    for (const name of readdirSync(dir)) rmSync(path.join(dir, name), { force: true, recursive: true })
  }
  for (const dir of ['research/snapshots', 'backtests']) rmSync(path.join(ROOT, 'data', dir), { force: true, recursive: true })
  rmSync(CALLS, { force: true })
})

async function axeViolations(page: Page) {
  await page.addScriptTag({ content: readFileSync(AXE, 'utf8') })
  return page.evaluate(async () => {
    // @ts-expect-error axe is injected above
    const result = await window.axe.run(document)
    return result.violations.map((v: { id: string; nodes: { target: string[] }[] }) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  })
}

/** Every panel has its answer: none is still loading. */
async function settled(page: Page, timeout = 30_000) {
  await expect(page.locator('[data-state="LOADING"]')).toHaveCount(0, { timeout })
}

test('every screen is usable within 2 s of navigation, its data within 2 s but the Map\'s first build', async ({ page }) => {
  test.setTimeout(240_000)
  const times: string[] = []
  for (const s of SCREENS) {
    await page.goto(s.path)
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    const ready = await page.evaluate(() => new Promise<number>((resolve) => {
      const find = () => performance.getEntriesByName('console-ready')[0]?.startTime
      const at = find()
      if (at !== undefined) return resolve(at)
      const wait = setInterval(() => { const t = find(); if (t !== undefined) { clearInterval(wait); resolve(t) } }, 20)
    }))
    const started = Date.now()
    await settled(page)
    const data = ready + (Date.now() - started)
    times.push(`${s.name}: ready ${Math.round(ready)} ms, data ${Math.round(data)} ms`)
    expect(ready, `${s.name} ready`).toBeLessThan(2_000)
    if (s.name !== 'Map') expect(data, `${s.name} data`).toBeLessThan(2_000)
  }
  console.log(times.join('\n'))
})

for (const theme of ['dark', 'light', 'solarized'] as const) {
  test(`axe passes every rule on every screen, ${theme}`, async ({ page }) => {
    test.setTimeout(240_000)
    if (theme === 'solarized') await page.addInitScript(() => localStorage.setItem('ait-theme', 'solarized'))
    else await page.emulateMedia({ colorScheme: theme })
    const found: string[] = []
    for (const s of SCREENS) {
      await page.goto(s.path)
      await settled(page)
      for (const v of await axeViolations(page)) found.push(`${s.name}: ${v}`)
    }
    expect(found).toEqual([])
  })
}

test('every screen at 200% zoom: nothing runs off the side but a table or a chart in its own scroll', async ({ page }) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 640, height: 450 })                         // 1280 x 900 at 200%
  const found: string[] = []
  for (const s of SCREENS) {
    await page.goto(s.path)
    await settled(page)
    const wide = await page.evaluate(() => {
      const over = (el: Element | null) => (el ? el.scrollWidth - el.clientWidth : 0)
      return { page: over(document.documentElement), banner: over(document.querySelector('header')),
               main: over(document.querySelector('main')) }
    })
    for (const [where, px] of Object.entries(wide)) if (px > 1) found.push(`${s.name}: the ${where} runs ${px} px off the side`)
    // The top bar leaves the screen room: the working area starts in the upper part and keeps 40% of the height.
    const main = await page.locator('main').boundingBox()
    if (!main || main.y > 450 * 0.6 || main.height < 450 * 0.4) {
      found.push(`${s.name}: the screen gets ${Math.round(main?.height ?? 0)} px of 450, from ${Math.round(main?.y ?? 0)} px down`)
    }
  }
  expect(found).toEqual([])
})

/** Tab until `target` has the focus: the keyboard's own way there. */
async function tabTo(page: Page, target: Locator, max = 300) {
  for (let i = 0; i < max; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return
    await page.keyboard.press('Tab')
  }
  throw new Error(`no tab stop reached ${target} in ${max} presses`)
}

test('keyboard only: a call saved in the Compass', async ({ page }) => {
  rmSync(CALLS, { force: true })
  await page.goto('/compass')
  await expect(page.getByTestId('stream')).toHaveText('Stream live', { timeout: 10_000 })
  const gold = page.getByRole('row', { name: /^XAUUSD/ })
  await tabTo(page, gold.getByRole('radio').first())
  await page.keyboard.press('Space')
  await expect(gold.getByRole('radio', { name: /Bullish/ })).toBeChecked()
  await tabTo(page, gold.getByRole('textbox', { name: 'XAUUSD draw' }))
  await page.keyboard.type('2712.4')
  await page.keyboard.press('Tab')
  await expect(gold.getByRole('textbox', { name: 'XAUUSD protected' })).toBeFocused()
  await page.keyboard.type('2655')
  await tabTo(page, page.getByRole('button', { name: 'Save XAUUSD' }))
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status', { name: 'XAUUSD' })).toContainText('Saved')      // the demo runs ORACLE: it says so
  expect(JSON.parse(readFileSync(CALLS, 'utf8'))[0]).toMatchObject({ instrument: 'XAUUSD', side: 'BULLISH', draw: 2712.4,
                                                                     protected: 2655 })
})

test('keyboard only: a kill pressed', async ({ page }) => {
  rmSync(REQUEST, { force: true })
  await page.goto('/')
  await expect(page.getByTestId('stream')).toHaveText('Stream live', { timeout: 10_000 })
  await tabTo(page, page.getByRole('button', { name: 'Kill', exact: true }))
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Kill switch' })
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()       // the safe choice first
  expect(existsSync(REQUEST)).toBe(false)
  await tabTo(page, dialog.getByRole('button', { name: 'Kill now' }), 10)
  await page.keyboard.press('Enter')
  await expect.poll(() => (existsSync(REQUEST) ? JSON.parse(readFileSync(REQUEST, 'utf8')).action : null)).toBe('KILL')
  rmSync(REQUEST, { force: true })
})
