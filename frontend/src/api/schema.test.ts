// @vitest-environment node
/**
 * The TypeScript types are the committed OpenAPI schema's (frontend-suite Requirement 20.6). The Python side checks
 * the schema against the API (test_console_api_core); this checks the types against the schema.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { generate, SCHEMA, TYPES } from '../../scripts/gen-api.mjs'

describe('the generated API types', () => {
  it('are the committed schema, generated (else: npm run gen:api)', async () => {
    const committed = readFileSync(path.resolve(TYPES), 'utf8').replace(/\r\n/g, '\n')    // git may check out CRLF
    expect(committed).toBe(await generate(path.resolve(SCHEMA)))
  })
})
