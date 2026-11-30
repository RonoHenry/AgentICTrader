/**
 * One hook per endpoint (frontend-suite design.md "Data flow"). Each query's key starts with the stream topic that
 * changes it, so an event invalidates exactly the queries it concerns (Requirement 5.2): `['status', 'meta']` is
 * refetched with `['status']`, because the meta reads the runner's settings from its status. The ledger is also
 * refreshed by the topics that feed its divergence (stream.tsx `topicKeys`).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api, unwrap } from './client'

export const queryKeys = {
  status: ['status'] as const,
  meta: ['status', 'meta'] as const,
  limits: ['status', 'limits'] as const,          // the risk per trade comes from the runner's status
  ledger: ['ledger'] as const,
  bridge: ['bridge'] as const,
  account: ['account'] as const,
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
export function useLedger({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.ledger,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/hands/ledger', { signal })),
    enabled,
  })
}

/** What the bridge decided for each intent, newest first (Requirement 9.1). */
export function useBridge() {
  return useQuery({
    queryKey: queryKeys.bridge,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/hands/bridge', { signal })),
  })
}

/** The demo account as the runner last synced it (Requirement 9.3). */
export function useAccount() {
  return useQuery({
    queryKey: queryKeys.account,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/hands/account', { signal })),
  })
}

/** The risk gate's limits, read-only (Requirement 9.5). */
export function useLimits() {
  return useQuery({
    queryKey: queryKeys.limits,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/hands/limits', { signal })),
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

export type ControlAction = 'PAUSE' | 'RESUME' | 'KILL'

/**
 * Ask the runner to pause, resume or kill (Requirement 10.4). The API writes the request; the runner obeys and
 * acknowledges it. A refusal (409: a request already waiting) throws, with the API's reason.
 */
export function useSendControl() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ action, note = null }: { action: ControlAction; note?: string | null }) =>
      unwrap(await api.POST('/api/control', { body: { action, note } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.control }),
  })
}