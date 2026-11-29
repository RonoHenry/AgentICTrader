/**
 * The typed client and its queries (frontend-suite task 472, Requirements 20.6, 22.3): the Console reads the API
 * through types generated from its OpenAPI schema, against MSW handlers serving envelopes typed by the same schema.
 */
import { renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { noStatus, okMeta, okStatus } from '@/test/fixtures'
import { withQuery } from '@/test/render'
import { server } from '@/test/server'

import { apiBase, withConsoleHeader } from './client'
import { queryKeys, useMeta, useStatus } from './queries'

describe('the typed client', () => {
  it('reads the runner status envelope', async () => {
    server.use(http.get('/api/live/status', () => HttpResponse.json(okStatus)))
    const { result } = renderHook(() => useStatus(), { wrapper: withQuery() })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.state).toBe('OK')
    expect(result.current.data?.data?.markets[0].state).toBe('ARMED')
    expect(result.current.data?.data?.markets[0].theses[0].side).toBe('BULLISH')
  })

  it('reads the meta', async () => {
    server.use(http.get('/api/meta', () => HttpResponse.json(okMeta)))
    const { result } = renderHook(() => useMeta(), { wrapper: withQuery() })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.data?.markets).toContain('XAUUSD')
  })

  it('passes a NO_DATA envelope through as data: a panel says why, it is not an error', async () => {
    server.use(http.get('/api/live/status', () => HttpResponse.json(noStatus)))
    const { result } = renderHook(() => useStatus(), { wrapper: withQuery() })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.state).toBe('NO_DATA')
    expect(result.current.data?.error).toMatch(/python -m thesis_engine live/)
  })

  it('turns a refusal into a query error that names it', async () => {
    server.use(http.get('/api/live/status', () =>
      HttpResponse.json({ refused: 'HOST', detail: "the Host 'x' isn't this machine's" }, { status: 403 })))
    const { result } = renderHook(() => useStatus(), { wrapper: withQuery() })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(String(result.current.error)).toMatch(/403/)
    expect(String(result.current.error)).toMatch(/HOST/)
  })

  it('turns an API that does not answer into a query error', async () => {
    server.use(http.get('/api/live/status', () => HttpResponse.error()))
    const { result } = renderHook(() => useStatus(), { wrapper: withQuery() })
    await waitFor(() => expect(result.current.isError).toBe(true))
  })

  it('marks every write with X-Console: 1 and leaves reads alone', () => {
    for (const method of ['POST', 'PUT', 'DELETE']) {
      expect(withConsoleHeader(new Request('http://localhost/api/x', { method })).headers.get('X-Console')).toBe('1')
    }
    expect(withConsoleHeader(new Request('http://localhost/api/x')).headers.get('X-Console')).toBeNull()
  })

  it('keys each query by its stream topic, so one event refetches what it changed', () => {
    expect(queryKeys.status).toEqual(['status'])
    expect(queryKeys.meta[0]).toBe('status')            // the meta reads the runner's settings from its status
  })

  it('reaches the API through its own origin (the /api rewrite)', () => {
    expect(apiBase()).toBe(window.location.origin)
  })
})
