import { createHash, randomBytes } from 'node:crypto'
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm'
import type { FastifyRequest } from 'fastify'
import type { Me, Role } from '@shiftcover/domain'
import type { Db } from '../db/client.ts'
import { sessions, staff, units } from '../db/schema.ts'
import { HttpError } from '../errors.ts'

/** The signed-in staff member. Always derived on the server from the session, never from the request body. */
export type Actor = {
  id: string
  name: string
  role: Role
  unitId: string
  unitName: string
  tokenHash: string
}

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex')

export function toMe(actor: Pick<Actor, 'id' | 'name' | 'role' | 'unitId' | 'unitName'>): Me {
  return { id: actor.id, name: actor.name, role: actor.role, unit: { id: actor.unitId, name: actor.unitName } }
}

/** Creates a session. Only the SHA-256 hash of the token is stored. */
export async function createSession(db: Db, staffId: string, ttlMs: number): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + ttlMs)
  await db.transaction(async tx => {
    await tx.delete(sessions).where(lt(sessions.expiresAt, sql`now() - interval '1 day'`))
    await tx.insert(sessions).values({ tokenHash: hashToken(token), staffId, expiresAt })
  })
  return { token, expiresAt }
}

export async function revokeSession(db: Db, tokenHash: string): Promise<void> {
  await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.tokenHash, tokenHash))
}

function bearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization
  if (!header) return null
  const match = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(header)
  return match?.[1] ?? null
}

export async function authenticate(db: Db, request: FastifyRequest): Promise<Actor> {
  const token = bearerToken(request)
  if (!token) throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in to continue.')
  const tokenHash = hashToken(token)
  const [row] = await db
    .select({ id: staff.id, name: staff.name, role: staff.role, unitId: staff.unitId, unitName: units.name })
    .from(sessions)
    .innerJoin(staff, eq(staff.id, sessions.staffId))
    .innerJoin(units, eq(units.id, staff.unitId))
    .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt), gt(sessions.expiresAt, sql`now()`)))
  if (!row) throw new HttpError(401, 'UNAUTHENTICATED', 'Your session has ended. Sign in again.')
  return { ...row, role: row.role as Role, tokenHash }
}
