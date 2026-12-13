import { getRandomBytes } from 'expo-crypto'
import { Platform } from 'react-native'
import type { ApiErrorBody, ErrorCode } from '@shiftcover/domain'
import { apiBaseUrl, REQUEST_TIMEOUT_MS } from '../config'

/** The server answered with an error. The answer is definitive. */
export class ApiError extends Error {
  readonly status: number
  readonly code: ErrorCode
  readonly body: ApiErrorBody['error']
  constructor(status: number, body: ApiErrorBody['error']) {
    super(body.message)
    this.status = status
    this.code = body.code
    this.body = body
  }
}

/** The device is offline. The request was not sent. */
export class OfflineError extends Error {}

/** The request may or may not have reached the server: timeout or dropped connection. */
export class NetworkError extends Error {}

/** A random key for one user action. Reused for retries of that action, so the server applies it at most once. */
export function newIdempotencyKey(): string {
  return Array.from(getRandomBytes(16), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function isOffline(): boolean {
  return Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.onLine === false
}

type Options = { token?: string | null; body?: unknown; idempotencyKey?: string }

export async function apiRequest<T>(method: 'GET' | 'POST' | 'PUT', path: string, options: Options = {}): Promise<T> {
  // Never queue a change for later: if the browser knows it is offline, nothing is sent.
  if (method !== 'GET' && isOffline()) throw new OfflineError('Offline')

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.token) headers.Authorization = `Bearer ${options.token}`
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  let response: Response
  try {
    response = await fetch(`${apiBaseUrl()}${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    })
  } catch {
    throw isOffline() && method === 'GET' ? new OfflineError('Offline') : new NetworkError('No response')
  } finally {
    clearTimeout(timer)
  }

  if (response.status === 204) return undefined as T
  let json: unknown
  try {
    json = await response.json()
  } catch {
    throw new NetworkError('Unreadable response')
  }
  if (!response.ok) {
    const body = (json as ApiErrorBody | null)?.error ?? { code: 'INTERNAL', message: `HTTP ${response.status}` }
    throw new ApiError(response.status, body as ApiErrorBody['error'])
  }
  return json as T
}
