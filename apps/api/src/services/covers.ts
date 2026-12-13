import { and, asc, eq, inArray } from 'drizzle-orm'
import { COVERING_STATUSES, OPEN_STATUSES, type AuditEvent, type CoverView, type PreviewView } from '@shiftcover/domain'
import type { Tx } from '../db/client.ts'
import { auditEvents, coverPeriods, coverRooms, staff } from '../db/schema.ts'
import { HttpError, badRequest, forbidden, invalidTransition, notFound } from '../errors.ts'
import type { Actor } from './auth.ts'
import { buildPreview, loadCarerState, loadCoverInUnit, loadRegularRooms, previewVersion, type Queryable } from './state.ts'

/*
 * Concurrency rule used by every write that can change what a carer receives:
 * lock that carer's `staff` row first (SELECT ... FOR NO KEY UPDATE), then the cover period row.
 * Lead edits to regular rooms take the same staff-row lock. So an accept, a return request,
 * a confirmation and an assignment edit for the same carer run one after another, and each
 * re-reads the current rows after it gets the lock. Locks are always taken in staff ID order,
 * then cover rows, which avoids deadlocks.
 */
export async function lockStaff(tx: Tx, ids: string[]): Promise<void> {
  const sorted = [...new Set(ids)].sort()
  await tx.select({ id: staff.id }).from(staff).where(inArray(staff.id, sorted)).orderBy(asc(staff.id)).for('no key update')
}

async function lockCover(tx: Tx, coverId: string) {
  const [row] = await tx
    .select({ id: coverPeriods.id, status: coverPeriods.status })
    .from(coverPeriods)
    .where(eq(coverPeriods.id, coverId))
    .for('no key update')
  if (!row) throw notFound('That cover request no longer exists.')
  return row
}

export async function writeAudit(
  tx: Tx,
  actor: Actor,
  event: AuditEvent,
  fields: { coverId?: string; subjectStaffId?: string; details?: Record<string, unknown> } = {},
): Promise<void> {
  await tx.insert(auditEvents).values({
    unitId: actor.unitId,
    actorId: actor.id,
    event,
    coverId: fields.coverId ?? null,
    subjectStaffId: fields.subjectStaffId ?? null,
    details: fields.details ?? {},
  })
}

function requireCarer(actor: Actor): void {
  if (actor.role !== 'carer') throw forbidden('Only carers can take part in cover.')
}

async function requireCover(q: Queryable, actor: Actor, coverId: string): Promise<CoverView> {
  const cover = await loadCoverInUnit(q, coverId, actor.unitId)
  // A period in another unit looks exactly like a missing one, so IDs reveal nothing across units.
  if (!cover) throw notFound('That cover request was not found in your unit.')
  return cover
}

async function isOnBreak(q: Queryable, staffId: string): Promise<boolean> {
  const rows = await q
    .select({ id: coverPeriods.id })
    .from(coverPeriods)
    .where(and(eq(coverPeriods.requesterId, staffId), inArray(coverPeriods.status, [...COVERING_STATUSES])))
  return rows.length > 0
}

async function isCovering(q: Queryable, staffId: string): Promise<boolean> {
  const rows = await q
    .select({ id: coverPeriods.id })
    .from(coverPeriods)
    .where(and(eq(coverPeriods.covererId, staffId), inArray(coverPeriods.status, [...COVERING_STATUSES])))
  return rows.length > 0
}

/** Ben asks a colleague to cover some of his regular rooms. */
export async function createCover(
  tx: Tx,
  actor: Actor,
  input: { covererId: string; rooms: number[] },
): Promise<CoverView> {
  requireCarer(actor)
  if (input.covererId === actor.id) throw badRequest('Choose a colleague other than yourself.')
  const [coverer] = await tx
    .select({ id: staff.id, name: staff.name, role: staff.role })
    .from(staff)
    .where(and(eq(staff.id, input.covererId), eq(staff.unitId, actor.unitId)))
  if (!coverer || coverer.role !== 'carer') throw notFound('That colleague was not found in your unit.')

  await lockStaff(tx, [actor.id, coverer.id])

  const open = await tx
    .select({ id: coverPeriods.id })
    .from(coverPeriods)
    .where(and(eq(coverPeriods.requesterId, actor.id), inArray(coverPeriods.status, [...OPEN_STATUSES])))
  if (open.length > 0) throw invalidTransition('You already have an open cover request.')
  if (await isCovering(tx, actor.id)) {
    throw invalidTransition('Hand back the rooms you are covering before asking for cover.')
  }
  if (await isOnBreak(tx, coverer.id)) throw invalidTransition(`${coverer.name} is on a break right now.`)

  const regular = new Set(await loadRegularRooms(tx, actor.id))
  const notMine = input.rooms.filter(room => !regular.has(room))
  if (notMine.length > 0) {
    throw badRequest(`You can only ask for cover for your own regular rooms. Not yours: ${notMine.join(', ')}.`)
  }

  const [created] = await tx
    .insert(coverPeriods)
    .values({ unitId: actor.unitId, requesterId: actor.id, covererId: coverer.id, status: 'requested' })
    .returning({ id: coverPeriods.id })
  if (!created) throw new Error('Insert returned no row')
  await tx.insert(coverRooms).values(input.rooms.map(room => ({ coverId: created.id, unitId: actor.unitId, room })))
  await writeAudit(tx, actor, 'cover.requested', {
    coverId: created.id,
    subjectStaffId: coverer.id,
    details: { rooms: input.rooms },
  })
  return requireCover(tx, actor, created.id)
}

/** Asha answers a request. Accepting adds temporary cover; regular assignments are never touched. */
export async function respondToCover(
  tx: Tx,
  actor: Actor,
  coverId: string,
  answer: 'accept' | 'decline',
): Promise<CoverView> {
  requireCarer(actor)
  const before = await requireCover(tx, actor, coverId)
  if (before.coverer.id !== actor.id) throw forbidden('Only the colleague who was asked can answer this request.')

  await lockStaff(tx, [before.requester.id, before.coverer.id])
  const locked = await lockCover(tx, coverId)
  if (locked.status !== 'requested') {
    const done = (answer === 'accept' && locked.status !== 'declined') || (answer === 'decline' && locked.status === 'declined')
    throw new HttpError(409, done ? 'ALREADY_DONE' : 'INVALID_TRANSITION', 'This request has already been answered.', {
      cover: await requireCover(tx, actor, coverId),
    })
  }
  if (answer === 'accept') {
    // Both rules hold for the whole unit: nobody covers while on a break, and nobody goes on a break while
    // covering. Both staff rows are locked above, so neither can change before this transaction commits.
    if (await isOnBreak(tx, actor.id)) {
      throw invalidTransition('You are on a break, so you cannot cover anyone right now.')
    }
    if (await isCovering(tx, before.requester.id)) {
      throw invalidTransition(
        `${before.requester.name} is now covering for a colleague, so this break cannot start until those rooms are handed back. You can decline instead.`,
      )
    }
  }

  await tx
    .update(coverPeriods)
    .set({ status: answer === 'accept' ? 'active' : 'declined', respondedAt: new Date() })
    .where(eq(coverPeriods.id, coverId))
  await writeAudit(tx, actor, answer === 'accept' ? 'cover.accepted' : 'cover.declined', {
    coverId,
    subjectStaffId: before.requester.id,
    details: { rooms: before.rooms },
  })
  return requireCover(tx, actor, coverId)
}

/** Read-only preview of what the coverer keeps and gives back if this period ends. */
export async function getPreview(q: Queryable, actor: Actor, coverId: string): Promise<PreviewView> {
  const cover = await requireCover(q, actor, coverId)
  const involved = cover.coverer.id === actor.id || cover.requester.id === actor.id
  if (!involved && actor.role !== 'lead') throw forbidden('Only the two colleagues involved can see this preview.')
  if (cover.status !== 'active' && cover.status !== 'return_pending') {
    throw invalidTransition('This cover is not active, so there is nothing to hand back.', { cover })
  }
  return buildPreview(await loadCarerState(q, cover.coverer.id), cover)
}

async function lockAndCheckPreview(tx: Tx, cover: CoverView, sentVersion: string) {
  await lockStaff(tx, [cover.requester.id, cover.coverer.id])
  const locked = await lockCover(tx, cover.id)
  // Re-read every relevant assignment and cover period now that nobody else can change them.
  const state = await loadCarerState(tx, cover.coverer.id)
  const current = previewVersion(state, cover.id)
  return { locked, state, current, stale: current !== sentVersion }
}

/** Asha, the coverer, asks to hand the rooms back after checking the preview. */
export async function requestReturn(tx: Tx, actor: Actor, coverId: string, sentVersion: string): Promise<CoverView> {
  requireCarer(actor)
  const cover = await requireCover(tx, actor, coverId)
  if (cover.coverer.id !== actor.id) throw forbidden('Only the colleague covering these rooms can request the return.')
  const { locked, state, current, stale } = await lockAndCheckPreview(tx, cover, sentVersion)
  if (locked.status === 'return_pending' || locked.status === 'ended') {
    throw new HttpError(409, 'ALREADY_DONE', 'The return has already been requested.', {
      cover: await requireCover(tx, actor, coverId),
    })
  }
  if (locked.status !== 'active') throw invalidTransition('This cover is not active.')
  const fresh = await requireCover(tx, actor, coverId)
  if (stale) {
    throw new HttpError(409, 'STALE_PREVIEW', 'Your rooms changed since this preview. Check the updated preview.', {
      preview: buildPreview(state, fresh),
    })
  }
  const preview = buildPreview(state, fresh)
  await tx
    .update(coverPeriods)
    .set({ status: 'return_pending', returnRequestedAt: new Date(), returnPreviewVersion: current })
    .where(eq(coverPeriods.id, coverId))
  await writeAudit(tx, actor, 'cover.return_requested', {
    coverId,
    subjectStaffId: cover.requester.id,
    details: { keep: preview.keep.map(entry => entry.room), giveBack: preview.giveBack, version: current },
  })
  return requireCover(tx, actor, coverId)
}

/** Ben, the returning colleague, confirms. Only now does the cover end. */
export async function confirmReturn(
  tx: Tx,
  actor: Actor,
  coverId: string,
  sentVersion: string,
): Promise<{ cover: CoverView; covererRooms: number[] }> {
  requireCarer(actor)
  const cover = await requireCover(tx, actor, coverId)
  if (cover.requester.id !== actor.id) throw forbidden('Only the colleague returning from the break can confirm.')
  const { locked, state, current, stale } = await lockAndCheckPreview(tx, cover, sentVersion)
  if (locked.status === 'ended') {
    throw new HttpError(409, 'ALREADY_DONE', 'This return was already confirmed.', {
      cover: await requireCover(tx, actor, coverId),
    })
  }
  if (locked.status !== 'return_pending') {
    throw invalidTransition(`${cover.coverer.name} has not asked to hand the rooms back yet.`)
  }
  const fresh = await requireCover(tx, actor, coverId)
  if (stale) {
    // Nothing is written: the cover stays active until someone confirms the refreshed preview.
    throw new HttpError(
      409,
      'STALE_PREVIEW',
      `${cover.coverer.name}'s rooms changed since this preview. Check the updated preview before confirming.`,
      { preview: buildPreview(state, fresh) },
    )
  }
  const preview = buildPreview(state, fresh)
  await tx.update(coverPeriods).set({ status: 'ended', endedAt: new Date() }).where(eq(coverPeriods.id, coverId))
  await writeAudit(tx, actor, 'cover.return_confirmed', {
    coverId,
    subjectStaffId: cover.coverer.id,
    details: { keep: preview.keep.map(entry => entry.room), giveBack: preview.giveBack, version: current },
  })
  const after = await loadCarerState(tx, cover.coverer.id)
  const keptRooms = preview.keep.map(entry => entry.room)
  const nowRooms = [...new Set([...after.regular, ...after.covers.flatMap(c => c.rooms)])].sort((a, b) => a - b)
  if (JSON.stringify(nowRooms) !== JSON.stringify(keptRooms)) {
    // Cannot happen while the staff-row lock is held; fail loudly rather than commit a surprise.
    throw new Error('Coverage after confirmation did not match the checked preview')
  }
  return { cover: await requireCover(tx, actor, coverId), covererRooms: nowRooms }
}
