/**
 * A fresh fixture data root for the e2e run (frontend-suite Requirement 20.7): frontend/.e2e-root, emptied and
 * recreated with the folders the runner and the broker side write to. Fixture files are added here as the screens
 * that read them arrive (task 482 builds one from a recorded run).
 */
import { mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.e2e-root')

rmSync(ROOT, { recursive: true, force: true })
for (const dir of ['data/research/thesis_engine/live', 'data/live', 'data/journal/context']) {
  mkdirSync(path.join(ROOT, dir), { recursive: true })
}
console.log(`fixture root ready: ${ROOT}`)
