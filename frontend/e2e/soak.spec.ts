/**
 * The soak (frontend-suite task 495, Requirement 19.4): the Console left open while a scripted runner writes, the JS
 * heap of each screen measured after a forced garbage collection at the start and at the end. It must grow by less
 * than 50 MB.
 *
 * Skipped in the normal run. Run it on its own:
 *
 *     SOAK_MINUTES=480 SOAK_EVERY_S=60 npx playwright test e2e/soak.spec.ts      the 8 hours, a cycle a minute
 *     SOAK_MINUTES=20 SOAK_EVERY_S=5 npx playwright test e2e/soak.spec.ts        20 minutes of 240 cycles (4 h's worth)
 *
 * Each cycle the runner's next status is written (`console_demo_root.py cycle`, with a new reason for EURUSD), and
 * EURUSD's journal and the ledger are touched, so the stream sends status, journal and ledger events to Command, the
 * Journal, Hands and Charts, each open in its own tab. The samples go to test-results/soak.log.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { type CDPSession, expect, type Page, test } from '@playwright/test'

const REPO = path.resolve(__dirname, '..', '..')
const ROOT = path.resolve(__dirname, '..', '.e2e-root')
const PYTHON = process.env.CONSOLE_PYTHON
  ?? path.join(REPO, '.venv', process.platform === 'win32' ? 'Scripts\\python.exe' : 'bin/python')
const SCRIPT = path.join(REPO, 'scripts', 'console_demo_root.py')
const MINUTES = Number(process.env.SOAK_MINUTES ?? 0)
const EVERY_S = Number(process.env.SOAK_EVERY_S ?? 60)
const LIMIT_MB = 50
const LOG = path.resolve(__dirname, '..', 'test-results', 'soak.log')
const SCREENS = { Command: '/', Journal: '/journal', Hands: '/hands', Charts: '/charts/EURUSD?tf=M15' }

test.skip(!MINUTES, 'the soak runs on its own: set SOAK_MINUTES (480 for the 8 hours) and SOAK_EVERY_S')

test.beforeAll(async () => {
  test.setTimeout(180_000)
  execFileSync(PYTHON, [SCRIPT, 'build', '--root', ROOT], { cwd: REPO, encoding: 'utf8', timeout: 180_000 })
})

test.afterAll(() => {
  for (const dir of [path.join(ROOT, 'data', 'research', 'thesis_engine', 'live'), path.join(ROOT, 'data', 'live')]) {
    for (const name of readdirSync(dir)) rmSync(path.join(dir, name), { force: true, recursive: true })
  }
  for (const dir of ['research/snapshots', 'backtests']) rmSync(path.join(ROOT, 'data', dir), { force: true, recursive: true })
})

/** The JS heap in use after a full garbage collection, in MB. */
async function heap(cdp: CDPSession): Promise<number> {
  await cdp.send('HeapProfiler.collectGarbage')
  const { usedSize } = await cdp.send('Runtime.getHeapUsage')
  return usedSize / 2 ** 20
}

test(`the heap grows by less than ${LIMIT_MB} MB over ${MINUTES} minutes, a runner cycle every ${EVERY_S} s`, async ({ context }) => {
  test.setTimeout((MINUTES + 10) * 60_000)
  mkdirSync(path.dirname(LOG), { recursive: true })
  writeFileSync(LOG, `soak: ${MINUTES} min, a cycle every ${EVERY_S} s, ${new Date().toISOString()}\n`)
  const tabs: { name: string; page: Page; cdp: CDPSession }[] = []
  for (const [name, url] of Object.entries(SCREENS)) {
    const page = await context.newPage()
    await page.goto(url)
    await expect(page.getByTestId('stream')).toHaveText('Stream live', { timeout: 15_000 })
    tabs.push({ name, page, cdp: await context.newCDPSession(page) })
  }
  const journal = path.join(ROOT, 'data', 'research', 'thesis_engine', 'live', 'EURUSD.jsonl')
  const ledger = path.join(ROOT, 'data', 'live', 'te_mt5_ledger.json')
  const cycle = (n: number) => {
    execFileSync(PYTHON, [SCRIPT, 'cycle', '--root', ROOT, '--market', 'EURUSD', '--why', `soak cycle ${n}`],
                 { cwd: REPO, timeout: 30_000 })
    const now = new Date()
    for (const f of [journal, ledger]) utimesSync(f, now, now)
  }
  const sample = async (label: string) => {
    const values = Object.fromEntries(await Promise.all(tabs.map(async (t) => [t.name, await heap(t.cdp)] as const)))
    appendFileSync(LOG, `${label} ${JSON.stringify(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.toFixed(1)])))}\n`)
    return values
  }

  for (let n = 0; n < 3; n += 1) { cycle(n); await tabs[0].page.waitForTimeout(EVERY_S * 1000) }   // warm-up
  const start = await sample('start')
  const end = Date.now() + MINUTES * 60_000
  let n = 3
  while (Date.now() < end) {
    cycle(n)
    await tabs[0].page.waitForTimeout(EVERY_S * 1000)
    if (n % 20 === 0) await sample(`cycle ${n}`)
    n += 1
  }
  await expect(tabs[0].page.getByTestId('heartbeat')).toContainText(/cycle/)       // the stream was still arriving
  const last = await sample(`end after ${n} cycles`)
  const growth = Object.fromEntries(Object.keys(start).map((k) => [k, last[k] - start[k]]))
  appendFileSync(LOG, `growth MB ${JSON.stringify(Object.fromEntries(Object.entries(growth).map(([k, v]) => [k, v.toFixed(1)])))}\n`)
  console.log(`soak: ${n} cycles; heap growth MB ${JSON.stringify(growth)}`)
  for (const [name, mb] of Object.entries(growth)) expect(mb, `${name} grew ${mb.toFixed(1)} MB`).toBeLessThan(LIMIT_MB)
})
