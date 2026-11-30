/**
 * Pause and the kill switch end to end (frontend-suite task 479, Requirement 10): the Console writes the request
 * through the Console API into the fixture root, and the test writes the runner's acknowledgement as the runner does
 * (thesis_engine.control; its own tests cover the runner). No runner and no broker are involved.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { expect, test } from '@playwright/test'

const LIVE = path.resolve(__dirname, '..', '.e2e-root', 'data', 'live')
const REQUEST = path.join(LIVE, 'te_control.json')
const ACK = path.join(LIVE, 'te_control_ack.json')

function request(): { seq: number; action: string } | null {
  return existsSync(REQUEST) ? JSON.parse(readFileSync(REQUEST, 'utf8')) : null
}

/** What the runner writes once it has obeyed request `seq`. */
function acknowledge(seq: number, action: string, mode: string) {
  writeFileSync(ACK, JSON.stringify({ seq, action, at: new Date().toISOString(), mode, closed: [], cancelled: [], failed: [], error: null }))
}

test.afterEach(() => {
  rmSync(REQUEST, { force: true })
  rmSync(ACK, { force: true })
})

test('pause is one press; the runner\'s answer shows', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('stream')).toHaveText('Stream live', { timeout: 10_000 })
  await page.getByRole('button', { name: 'Pause entries' }).click()
  await expect.poll(() => request()?.action).toBe('PAUSE')
  await expect(page.getByTestId('control-phase')).toContainText('PAUSE requested')
  acknowledge(request()!.seq, 'PAUSE', 'PAUSED')
  await expect(page.getByTestId('control-phase')).toContainText('PAUSE done by the runner', { timeout: 5_000 })
  await expect(page.getByRole('button', { name: 'Resume' })).toBeEnabled()
})

test('kill: the dialog, Cancel first, Kill now, and a silent runner named after 15 s', async ({ page }) => {
  test.setTimeout(45_000)
  await page.goto('/')
  await expect(page.getByTestId('stream')).toHaveText('Stream live', { timeout: 10_000 })
  await page.getByRole('button', { name: 'Kill', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Kill switch' })
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await expect(dialog).toContainText('send nothing until you press Resume')
  expect(request()).toBeNull()                                           // opening it sends nothing
  await dialog.getByRole('textbox', { name: /note/i }).fill('e2e')
  await dialog.getByRole('button', { name: 'Kill now' }).click()
  await expect.poll(() => request()?.action).toBe('KILL')
  await expect(page.getByTestId('control-phase')).toContainText('No answer from the runner in 15 s', { timeout: 25_000 })
})

test('halted: the banner stands on every screen, and Resume sends', async ({ page }) => {
  writeFileSync(REQUEST, JSON.stringify({ seq: 1, action: 'KILL', at: new Date().toISOString(), by: 'console', note: null }))
  acknowledge(1, 'KILL', 'HALTED')
  for (const screen of ['/', '/hands']) {
    await page.goto(screen)
    await expect(page.getByRole('region', { name: 'Halted' })).toContainText('nothing is sent')
  }
  await expect(page.getByTestId('stream')).toHaveText('Stream live', { timeout: 10_000 })
  await page.getByRole('region', { name: 'Halted' }).getByRole('button', { name: 'Resume' }).click()
  await expect.poll(() => request()?.action).toBe('RESUME')
})
