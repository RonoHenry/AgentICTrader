/**
 * The Charts screen in a real browser (frontend-suite task 486, Requirements 6, 18.4, 19.3), on the production build
 * and the Console API over the demo root (`scripts/console_demo_root.py`):
 * - the recorded run's candles (its bars, as a snapshot) and the machine's marks;
 * - the TradingView style white under the dark theme, Mono and Color following it;
 * - the crosshair, and a Journal row opening the chart at its time;
 * - 10,000 candles with every layer drawn within 300 ms.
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

type Run = { market: string; open_order: string; open_trade: string }
let run: Run

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  test.setTimeout(180_000)
  const out = execFileSync(PYTHON, [path.join(REPO, 'scripts', 'console_demo_root.py'), 'build', '--root', ROOT],
                           { cwd: REPO, encoding: 'utf8', timeout: 180_000 })
  run = JSON.parse(out.trim().split('\n').at(-1)!)
})

test.afterAll(() => {
  for (const dir of [path.join(ROOT, 'data', 'research', 'thesis_engine', 'live'), path.join(ROOT, 'data', 'live')]) {
    for (const name of readdirSync(dir)) rmSync(path.join(dir, name), { force: true, recursive: true })
  }
  rmSync(path.join(ROOT, 'data', 'research', 'snapshots'), { force: true, recursive: true })
})

const AT = '2022-01-26T08:00:00Z'                                      // the open trade's placing
const chartOf = (page: Page) => page.getByTestId('chart')

/** The chart pane's background pixel: what the canvas itself painted. */
async function background(page: Page): Promise<number[]> {
  return chartOf(page).evaluate((box) => {
    const canvases = [...box.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)
    for (const c of canvases) {
      const px = c.getContext('2d')?.getImageData(4, 4, 1, 1).data
      if (px && px[3] === 255) return [px[0], px[1], px[2]]
    }
    return []
  })
}

async function rendered(page: Page): Promise<number> {
  await expect(chartOf(page)).toHaveAttribute('data-render-ms', /\d/, { timeout: 15_000 })
  return Number(await chartOf(page).getAttribute('data-render-ms'))
}

async function axeViolations(page: Page) {
  await page.addScriptTag({ content: readFileSync(AXE, 'utf8') })
  return page.evaluate(async () => {
    // @ts-expect-error axe is injected above
    const result = await window.axe.run(document)
    return result.violations.map((v: { id: string; nodes: { target: string[] }[] }) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  })
}

test('the recorded run on the chart: its candles, the machine\'s marks, the thesis and what it sees', async ({ page }) => {
  await page.goto(`/charts/${run.market}?tf=M15&at=${AT}&order=${run.open_order}`)
  await rendered(page)
  await expect(page.getByTestId('chart-source')).toHaveText('SNAPSHOT demo-walk')
  await expect(page.locator('#chart-summary')).toContainText(/EURUSD M15: \d+ closed candles .* from the snapshot demo-walk; marks: \d+ machine/)
  await page.getByRole('button', { name: 'Markers as a table' }).click()
  const marks = page.getByRole('table', { name: 'Markers' })
  await expect(marks.getByRole('row').filter({ hasText: 'intent' }).first()).toBeVisible()
  await expect(marks.getByRole('row').filter({ hasText: 'MT5 fill' }).first()).toBeVisible()     // the broker beside it
  await expect(page.getByRole('region', { name: 'What it sees' })).toContainText(/IN TRADE|SPENT|THESIS|ARMED|AT LEVEL/)
  expect(await axeViolations(page)).toEqual([])
})

test('the TradingView style stays white under the dark theme; Mono and Color follow the theme', async ({ page }) => {
  await page.goto(`/charts/${run.market}?tf=M15&at=${AT}`)
  await expect(page.getByTestId('stream')).toHaveText('Stream live', { timeout: 10_000 })
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('dark')
  for (const shaded of ['Thesis', 'Killzones']) await page.getByRole('checkbox', { name: shaded }).uncheck()   // the bare pane
  await page.getByRole('button', { name: 'TradingView' }).click()
  await rendered(page)
  await expect.poll(() => background(page)).toEqual([255, 255, 255])
  await page.getByRole('button', { name: 'Mono' }).click()
  await expect.poll(async () => (await background(page))[0]).toBeLessThan(60)                    // the dark panel
  await page.getByRole('button', { name: 'Color' }).click()
  await expect.poll(async () => (await background(page))[0]).toBeLessThan(60)
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('light')
  await expect.poll(async () => (await background(page))[0]).toBeGreaterThan(200)               // Color, light theme
})

test('the crosshair shows what the machine saw by that bar', async ({ page }) => {
  await page.goto(`/charts/${run.market}?tf=M15&at=${AT}&order=${run.open_order}`)
  await rendered(page)
  const sees = page.getByRole('region', { name: 'What it sees' })
  await expect(sees).toContainText("at the chart's end")                // a recorded run: its "now" is the chart's end
  const box = (await chartOf(page).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await expect(sees).toContainText(/at \w{3} \d+ Jan \d\d:\d\d NY/)
})

test('a Journal row opens the chart at its time, with that trade', async ({ page }) => {
  await page.goto(`/journal?order=${run.open_order}`)
  await page.getByRole('link', { name: 'Open on chart' }).click()
  await expect(page).toHaveURL(new RegExp(`/charts/${run.market}\\?at=.*&order=${run.open_order}`))
  await rendered(page)
  await page.getByRole('button', { name: 'Markers as a table' }).click()
  await expect(page.getByRole('table', { name: 'Markers' }).locator('tr.bg-agent-soft').first()).toBeVisible()
})

test('10,000 candles with every layer are drawn within 300 ms', async ({ page }) => {
  await page.goto(`/charts/${run.market}?tf=M1&limit=10000&at=${AT}`)
  await rendered(page)
  await page.getByRole('checkbox', { name: 'Calendar' }).check()                                  // every layer on
  await expect(page.locator('#chart-summary')).toContainText('EURUSD M1: 10000 closed candles')
  await page.waitForTimeout(500)
  const ms = await rendered(page)
  console.log(`10,000 candles with every layer: drawn in ${ms} ms`)                              // the evidence, each run
  expect(ms).toBeLessThan(300)
})
