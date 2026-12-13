import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useCallback, useRef } from 'react'
import type { AuditEntry, CarerDashboard, CoverView, LeadOverview, PreviewView, RoomCheck } from '@shiftcover/domain'
import { POLL_INTERVAL_MS } from '../config'
import { useSession } from '../session'
import { ApiError, NetworkError, apiRequest, newIdempotencyKey } from './client'

/** The response was lost and a follow-up read shows the change has not been recorded (yet). */
export class NotAppliedError extends Error {}

type Method = 'GET' | 'POST' | 'PUT'

export function useAuthedRequest() {
  const { session, forget } = useSession()
  const token = session?.token ?? null
  return useCallback(
    async <T,>(method: Method, path: string, options: { body?: unknown; idempotencyKey?: string } = {}): Promise<T> => {
      try {
        return await apiRequest<T>(method, path, { ...options, token })
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) forget()
        throw error
      }
    },
    [token, forget],
  )
}

export const queryKeys = {
  dashboard: (staffId: string) => ['dashboard', staffId] as const,
  preview: (coverId: string) => ['preview', coverId] as const,
  lead: (staffId: string) => ['lead-overview', staffId] as const,
  audit: (staffId: string) => ['audit', staffId] as const,
  roomCheck: (staffId: string, room: number, nonce: number) => ['room-check', staffId, room, nonce] as const,
}

export function useDashboard() {
  const { session } = useSession()
  const request = useAuthedRequest()
  return useQuery({
    queryKey: queryKeys.dashboard(session?.me.id ?? ''),
    queryFn: () => request<CarerDashboard>('GET', '/me/dashboard'),
    enabled: session?.me.role === 'carer',
    refetchInterval: POLL_INTERVAL_MS,
  })
}

export function useLeadOverview() {
  const { session } = useSession()
  const request = useAuthedRequest()
  return useQuery({
    queryKey: queryKeys.lead(session?.me.id ?? ''),
    queryFn: () => request<LeadOverview>('GET', '/lead/overview'),
    enabled: session?.me.role === 'lead',
    refetchInterval: POLL_INTERVAL_MS,
  })
}

export function useAudit() {
  const { session } = useSession()
  const request = useAuthedRequest()
  return useQuery({
    queryKey: queryKeys.audit(session?.me.id ?? ''),
    queryFn: async () => (await request<{ entries: AuditEntry[] }>('GET', '/lead/audit?limit=40')).entries,
    enabled: session?.me.role === 'lead',
    refetchInterval: POLL_INTERVAL_MS,
  })
}

/**
 * A handover preview, read once and then held still while the person decides.
 * It is not polled: what they confirm is exactly what they saw. If the server's
 * data has moved on, the confirmation returns STALE_PREVIEW with a fresh preview.
 */
export function useFrozenPreview(coverId: string | null) {
  const request = useAuthedRequest()
  return useQuery({
    queryKey: queryKeys.preview(coverId ?? ''),
    queryFn: async () => (await request<{ preview: PreviewView }>('GET', `/covers/${coverId}/handover-preview`)).preview,
    enabled: coverId !== null,
    staleTime: Infinity,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

export function useRoomCheck(check: { room: number; nonce: number } | null) {
  const { session } = useSession()
  const request = useAuthedRequest()
  return useQuery({
    queryKey: queryKeys.roomCheck(session?.me.id ?? '', check?.room ?? 0, check?.nonce ?? 0),
    queryFn: () => request<RoomCheck>('GET', `/rooms/${check?.room}/check`),
    enabled: check !== null,
    staleTime: Infinity,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    retry: false,
  })
}

export function useFetchCover() {
  const request = useAuthedRequest()
  return useCallback(
    async (coverId: string) => (await request<{ cover: CoverView }>('GET', `/covers/${coverId}`)).cover,
    [request],
  )
}

export type ActionResult<T> = { data: T | null; verifiedAfterLoss: boolean }

type ActionConfig<V, T> = {
  method?: 'POST' | 'PUT'
  path: (vars: V) => string
  body?: (vars: V) => unknown
  /** After a lost response, reads the server to see whether the change was applied. */
  verify?: (vars: V) => Promise<boolean>
  invalidate: QueryKey[]
  onDone?: (result: ActionResult<T>, vars: V) => void
}

/**
 * A state change sent with an idempotency key.
 * - Mutations never wait for the network to come back: offline means "not sent" (networkMode 'always').
 * - A retry after a lost response reuses the same key, so the server applies the action at most once.
 * - Success is only reported after the server says so, either in the response or in a follow-up read.
 */
export function useAction<V, T>(config: ActionConfig<V, T>) {
  const queryClient = useQueryClient()
  const request = useAuthedRequest()
  const pending = useRef<{ key: string; signature: string } | null>(null)

  return useMutation<ActionResult<T>, Error, V>({
    networkMode: 'always',
    retry: false,
    mutationFn: async vars => {
      const path = config.path(vars)
      const body = config.body ? config.body(vars) : {}
      const signature = JSON.stringify([path, body])
      if (pending.current?.signature !== signature) pending.current = { key: newIdempotencyKey(), signature }
      try {
        const data = await request<T>(config.method ?? 'POST', path, { body, idempotencyKey: pending.current.key })
        return { data, verifiedAfterLoss: false }
      } catch (error) {
        if (error instanceof NetworkError && config.verify) {
          let applied: boolean
          try {
            applied = await config.verify(vars)
          } catch {
            throw error
          }
          if (applied) return { data: null, verifiedAfterLoss: true }
          throw new NotAppliedError('Not recorded')
        }
        throw error
      }
    },
    onSuccess: (result, vars) => {
      pending.current = null
      config.onDone?.(result, vars)
    },
    onError: error => {
      // Keep the key only when the outcome is unknown, so "Try again" cannot apply the action twice.
      if (!(error instanceof NetworkError || error instanceof NotAppliedError)) pending.current = null
    },
    onSettled: async () => {
      await Promise.all(config.invalidate.map(queryKey => queryClient.invalidateQueries({ queryKey })))
    },
  })
}
