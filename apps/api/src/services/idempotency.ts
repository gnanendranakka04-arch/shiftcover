import { createHash } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import type { Db, Tx } from '../db/client.ts'
import { idempotencyKeys } from '../db/schema.ts'
import { HttpError } from '../errors.ts'

export type StoredResult = { statusCode: number; body: unknown }
export type IdempotentResult = StoredResult & { replayed: boolean }

/**
 * Runs `work` and stores its successful result under (actor, key) in the same transaction.
 *
 * - First request: the key row is inserted, `work` runs, the response is saved, all in one commit.
 * - Retry after success (lost response, double tap): the stored response is returned and nothing runs again.
 * - Concurrent request with the same key: its INSERT waits on the primary key until the first commits,
 *   then finds the row and replays the stored response.
 * - If `work` throws, everything rolls back, including the key, so a later retry runs normally.
 * - Same key with a different request: rejected, because it would be ambiguous which one the client meant.
 */
export async function runIdempotent(
  db: Db,
  input: { actorId: string; key: string; route: string; payload: unknown },
  work: (tx: Tx) => Promise<StoredResult>,
): Promise<IdempotentResult> {
  const requestHash = createHash('sha256')
    .update(JSON.stringify([input.route, input.payload ?? null]))
    .digest('hex')

  return db.transaction(async tx => {
    const inserted = await tx
      .insert(idempotencyKeys)
      .values({ actorId: input.actorId, key: input.key, route: input.route, requestHash })
      .onConflictDoNothing()
      .returning({ key: idempotencyKeys.key })

    if (inserted.length === 0) {
      const [existing] = await tx
        .select()
        .from(idempotencyKeys)
        .where(and(eq(idempotencyKeys.actorId, input.actorId), eq(idempotencyKeys.key, input.key)))
      if (!existing || existing.requestHash !== requestHash || existing.statusCode === null) {
        throw new HttpError(
          422,
          'IDEMPOTENCY_KEY_REUSED',
          'This request key was already used for a different action. Refresh and try again.',
        )
      }
      return { statusCode: existing.statusCode, body: existing.response, replayed: true }
    }

    const result = await work(tx)
    await tx
      .update(idempotencyKeys)
      .set({ statusCode: result.statusCode, response: sql`${JSON.stringify(result.body)}::jsonb` })
      .where(and(eq(idempotencyKeys.actorId, input.actorId), eq(idempotencyKeys.key, input.key)))
    return { ...result, replayed: false }
  })
}
