import Constants from 'expo-constants'
import { Platform } from 'react-native'

/** How often active screens re-read server data. Documented in the README. */
export const POLL_INTERVAL_MS = 5_000
/** After this long without a successful refresh, data is shown as possibly out of date. */
export const STALE_AFTER_MS = 15_000
/** A request that takes longer than this is treated as a lost connection. */
export const REQUEST_TIMEOUT_MS = 10_000

const API_PORT = 4000

/**
 * API base URL.
 * 1. EXPO_PUBLIC_API_URL if set at build time (used by the browser tests and for phones).
 * 2. On web: the page's own host name on port 4000.
 * 3. On a phone in Expo Go: the development machine's address from the Metro host.
 */
export function apiBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL
  if (fromEnv) return fromEnv.replace(/\/$/, '')
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return `${window.location.protocol}//${window.location.hostname}:${API_PORT}`
  }
  const host = Constants.expoConfig?.hostUri?.split(':')[0]
  return `http://${host ?? 'localhost'}:${API_PORT}`
}
