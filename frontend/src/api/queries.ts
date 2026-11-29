/**
 * One hook per endpoint (frontend-suite design.md "Data flow"). Each query's key starts with the stream topic that
 * changes it, so an event invalidates exactly the queries it concerns (Requirement 5.2): `['status', 'meta']` is
 * refetched with `['status']`, because the meta reads the runner's settings from its status. The ledger is also
 * refreshed by the topics that feed its divergence (stream.tsx `topicKeys`).
 */
import { useQuery } from '@tanstack/react-query'

import { api, unwrap } from './client'

export const queryKeys = {
  status: ['status'] as const,
  meta: ['status', 'meta'] as const,
  ledger: ['ledger'] as const,
  control: ['control'] as const,
  calendar: (day?: string) => ['calendar', day ?? 'today'] as const,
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

/** The broker's trades, with how each differs from the paper (Requirement 9). */
export function useLedger() {
  return useQuery({
    queryKey: queryKeys.ledger,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/hands/ledger', { signal })),
  })
}

/** Pause and the kill switch: the runner's acknowledged mode and the last request (Requirement 10). */
export function useControl() {
  return useQuery({
    queryKey: queryKeys.control,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/control', { signal })),
  })
}

/** A New York day's high-impact releases; refetched every 15 min, so the day rolls over by itself. */
export function useCalendar(day?: string) {
  return useQuery({
    queryKey: queryKeys.calendar(day),
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/calendar', { signal, params: { query: { day } } })),
    refetchInterval: 15 * 60_000,
  })
}
