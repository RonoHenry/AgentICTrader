/**
 * One hook per endpoint (frontend-suite design.md "Data flow"). Each query's key starts with the stream topic that
 * changes it, so an event invalidates exactly the queries it concerns (Requirement 5.2): `['status', 'meta']` is
 * refetched with `['status']`, because the meta reads the runner's settings from its status.
 */
import { useQuery } from '@tanstack/react-query'

import { api, unwrap } from './client'

export const queryKeys = {
  status: ['status'] as const,
  meta: ['status', 'meta'] as const,
}

export function useStatus() {
  return useQuery({
    queryKey: queryKeys.status,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/live/status', { signal })),
  })
}

export function useMeta() {
  return useQuery({
    queryKey: queryKeys.meta,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/meta', { signal })),
  })
}
