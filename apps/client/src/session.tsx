import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Me, SessionResponse } from '@shiftcover/domain'
import { apiRequest } from './api/client'
import { storage } from './storage'

const KEY = 'shiftcover.session'

type Session = { token: string; expiresAt: string; me: Me }

type SessionContextValue = {
  ready: boolean
  session: Session | null
  signIn(staffId: string): Promise<Session>
  signOut(): Promise<void>
  /** Clears a session the server no longer accepts, without calling the server. */
  forget(): void
}

const SessionContext = createContext<SessionContextValue | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [ready, setReady] = useState(false)
  const [session, setSession] = useState<Session | null>(null)

  useEffect(() => {
    let cancelled = false
    storage
      .get(KEY)
      .then(raw => {
        if (cancelled || !raw) return
        const saved = JSON.parse(raw) as Session
        if (new Date(saved.expiresAt).getTime() > Date.now()) setSession(saved)
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const forget = useCallback(() => {
    setSession(null)
    queryClient.clear()
    void storage.remove(KEY)
  }, [queryClient])

  const signIn = useCallback(
    async (staffId: string) => {
      const result = await apiRequest<SessionResponse>('POST', '/auth/demo-sign-in', { body: { staffId } })
      const next = { token: result.token, expiresAt: result.expiresAt, me: result.me }
      queryClient.clear()
      await storage.set(KEY, JSON.stringify(next))
      setSession(next)
      return next
    },
    [queryClient],
  )

  const signOut = useCallback(async () => {
    const token = session?.token
    forget()
    if (token) await apiRequest('POST', '/auth/sign-out', { token }).catch(() => undefined)
  }, [forget, session])

  const value = useMemo(() => ({ ready, session, signIn, signOut, forget }), [ready, session, signIn, signOut, forget])
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext)
  if (!value) throw new Error('useSession must be used inside SessionProvider')
  return value
}
