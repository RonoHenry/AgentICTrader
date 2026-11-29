/**
 * npm run verify: what "done" means for a frontend task (frontend-suite Requirement 22.5). The type check, the lint,
 * the tests, the production build and its bundle budget, in that order, stopping at the first that fails.
 *
 * The build goes to .next-verify, so it never overwrites a dev server's .next. Every build folder's route types are
 * cleared first: a page moved or removed since a build leaves types the type check fails on, and Next writes them
 * again at its next build or dev compile. Next's telemetry is off.
 */
import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'

const DIST = '.next-verify'
const env = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', NEXT_DIST_DIR: DIST }
for (const dist of ['.next', DIST, '.next-e2e']) rmSync(`${dist}/types`, { recursive: true, force: true })
const steps = [
  ['types', 'npx', ['tsc', '--noEmit']],
  ['lint', 'npx', ['next', 'lint']],
  ['tests', 'npx', ['vitest', '--run']],
  ['build', 'npx', ['next', 'build']],
  ['budget', 'node', ['scripts/budget.mjs']],
]

for (const [name, command, args] of steps) {
  console.log(`\n── verify: ${name} ${'─'.repeat(Math.max(0, 60 - name.length))}`)
  const run = spawnSync(command, args, { stdio: 'inherit', env, shell: process.platform === 'win32' })
  if (run.status !== 0) {
    console.error(`\nverify FAILED at ${name}`)
    process.exit(run.status ?? 1)
  }
}
console.log(`\nverify: all ${steps.length} steps passed`)
