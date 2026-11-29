/**
 * The Console's production build serves on its e2e port and reaches the Console API through its own /api rewrite
 * (frontend-suite task 472, Requirements 21.3, 22.4). Both run on fixture data and their own ports (3199, 8799):
 * never the trader's servers or files.
 */
import { expect, test } from '@playwright/test'

test('the build serves on 3199', async ({ page }) => {
  const response = await page.goto('/')
  expect(response?.status()).toBeLessThan(400)
})

test('the API answers through the Console origin, on the fixture root', async ({ request }) => {
  const response = await request.get('/api/meta')
  expect(response.status()).toBe(200)
  const body = await response.json()
  expect(body.state).toBe('OK')
  expect(body.data.data_root).toMatch(/\.e2e-root$/)
  const status = await (await request.get('/api/live/status')).json()
  expect(status.state).toBe('NO_DATA')                       // the fixture root has no runner yet
})

test('a cross-site write through the proxy is refused', async ({ request }) => {
  const response = await request.post('/api/live/status', {
    headers: { Origin: 'https://evil.example', 'Content-Type': 'text/plain' },
    data: 'x',
  })
  expect(response.status()).toBe(403)
  expect((await response.json()).refused).toBe('ORIGIN')
})
