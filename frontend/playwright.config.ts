/**
 * The end-to-end tests (frontend-suite Requirement 22.4): the Console's production build and the Console API, each on
 * a fixture data root and its own port (3199, 8799). Never the trader's servers (3100, 8780, 8765) or live files.
 *
 *   npm run e2e
 *
 * The browser is the installed Microsoft Edge (no download); PW_CHANNEL=chromium uses Playwright's own.
 * CONSOLE_PYTHON names the Python that runs the API (default: the repo's .venv).
 */
import path from 'node:path'

import { defineConfig } from '@playwright/test'

const API_PORT = 8799
const WEB_PORT = 3199
const REPO = path.resolve(__dirname, '..')
const python = process.env.CONSOLE_PYTHON
  ?? path.join(REPO, '.venv', process.platform === 'win32' ? 'Scripts\\python.exe' : 'bin/python')

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  retries: 0,
  timeout: 30_000,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    channel: process.env.PW_CHANNEL ?? 'msedge',
    headless: true,
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      name: 'console-api',
      // A fresh fixture root each run (e2e/prepare-root.mjs), then the API on it.
      command: `node frontend/e2e/prepare-root.mjs && "${python}" -m console_api --port ${API_PORT} `
        + `--console-port ${WEB_PORT} --root frontend/.e2e-root --no-terminal`,     // never a real terminal
      cwd: REPO,
      url: `http://127.0.0.1:${API_PORT}/api/meta`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      name: 'console',
      // Its own build (.next-e2e), with the /api rewrite pointed at the e2e API.
      command: `npx next build && npx next start -H 127.0.0.1 -p ${WEB_PORT}`,
      url: `http://127.0.0.1:${WEB_PORT}/`,
      env: { CONSOLE_API_URL: `http://127.0.0.1:${API_PORT}`, NEXT_DIST_DIR: '.next-e2e', NEXT_TELEMETRY_DISABLED: '1' },
      reuseExistingServer: false,
      timeout: 300_000,
    },
  ],
})
