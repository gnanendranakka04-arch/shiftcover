import { createHash } from 'node:crypto'
import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import {
  COVERING_STATUSES,
  coverageByRoom,
  handoverPreview,
  type CoverSource,
  type CoverStatus,
  type CoverView,
  type PreviewView,
  type ReasonView,
  type RoomCoverage,
  type RoomView,
  type StaffRef,
} from '@shiftcover/domain'
import type { Db, Tx } from '../db/client.ts'
import { coverPeriods, coverRooms, regularAssignments, staff } from '../db/schema.ts'

/** Either the pool or an open transaction. Reads inside a transaction see its own locks and writes. */
export type Queryable = Db | Tx

export type CarerCover = CoverSource & { requester: StaffRef }

/** The inputs of the coverage rule for one carer, read from the database as they are now. */
export type CarerState = {
  regular: number[]
  covers: CarerCover[]
}

export async function loadRegularRooms(q: Queryable, staffId: string): Promise<number[]> {
  const rows = await q
    .select({ room: regularAssignments.room })
    .from(regularAssignments)
    .where(eq(regularAssignments.staffId, staffId))
    .orderBy(asc(regularAssignments.room))
  return rows.map(row => row.room)
}

const roomsOf = sql<number[]>`array(select ${coverRooms.room} from ${coverRooms} where ${coverRooms.coverId} = ${coverPeriods.id} order by 1)`

/** Regular rooms plus every active or return-pending period this carer is covering. */
export async function loadCarerState(q: Queryable, staffId: string): Promise<CarerState> {
  const regular = await loadRegularRooms(q, staffId)
  const rows = await q
    .select({
      id: coverPeriods.id,
      requesterId: coverPeriods.requesterId,
      requesterName: staff.name,
      rooms: roomsOf,
    })
    .from(coverPeriods)
    .innerJoin(staff, eq(staff.id, coverPeriods.requesterId))
    .where(and(eq(coverPeriods.covererId, staffId), inArray(coverPeriods.status, [...COVERING_STATUSES])))
    .orderBy(asc(coverPeriods.id))
  const covers = rows.map(row => ({
    id: row.id,
    requesterId: row.requesterId,
    rooms: row.rooms,
    requester: { id: row.requesterId, name: row.requesterName },
  }))
  return { regular, covers }
}

export function toRoomViews(entries: RoomCoverage[], covers: CarerCover[]): RoomView[] {
  const requesters = new Map(covers.map(cover => [cover.id, cover.requester]))
  return entries.map(entry => ({
    room: entry.room,
    reasons: entry.reasons.map((reason): ReasonView =>
      reason.kind === 'regular'
        ? { kind: 'regular' }
        : {
            kind: 'cover',
            coverId: reason.coverId,
            requester: requesters.get(reason.coverId) ?? { id: reason.requesterId, name: reason.requesterId },
          },
    ),
  }))
}

export function currentRoomViews(state: CarerState): RoomView[] {
  return toRoomViews(coverageByRoom(state.regular, state.covers), state.covers)
}

/**
 * Fingerprint of everything a handover preview depends on: the carer's regular rooms,
 * every period they cover with its rooms, and the period that would end.
 * Status changes between active and return-pending do not change it.
 */
export function previewVersion(state: CarerState, endingId: string): string {
  const canonical = JSON.stringify({
    regular: [...state.regular].sort((a, b) => a - b),
    covers: state.covers
      .map(cover => [cover.id, [...cover.rooms].sort((a, b) => a - b)] as const)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    endingId,
  })
  return createHash('sha256').update(canonical).digest('hex').slice(0, 16)
}

export function buildPreview(state: CarerState, cover: CoverView): PreviewView {
  const preview = handoverPreview(state.regular, state.covers, cover.id)
  return {
    coverId: cover.id,
    coverer: cover.coverer,
    requester: cover.requester,
    current: currentRoomViews(state).map(view => view.room),
    keep: toRoomViews(preview.keep, state.covers),
    giveBack: preview.giveBack,
    version: previewVersion(state, cover.id),
    generatedAt: new Date().toISOString(),
  }
}

const requesterStaff = alias(staff, 'requester')
const covererStaff = alias(staff, 'coverer')

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null)

/** Cover periods with names and rooms, filtered by the given condition. */
export async function loadCoverViews(q: Queryable, where: SQL | undefined, limit = 50): Promise<CoverView[]> {
  const rows = await q
    .select({
      id: coverPeriods.id,
      status: coverPeriods.status,
      requesterId: coverPeriods.requesterId,
      requesterName: requesterStaff.name,
      covererId: coverPeriods.covererId,
      covererName: covererStaff.name,
      rooms: roomsOf,
      requestedAt: coverPeriods.requestedAt,
      respondedAt: coverPeriods.respondedAt,
      returnRequestedAt: coverPeriods.returnRequestedAt,
      endedAt: coverPeriods.endedAt,
    })
    .from(coverPeriods)
    .innerJoin(requesterStaff, eq(requesterStaff.id, coverPeriods.requesterId))
    .innerJoin(covererStaff, eq(covererStaff.id, coverPeriods.covererId))
    .where(where)
    .orderBy(desc(coverPeriods.requestedAt), asc(coverPeriods.id))
    .limit(limit)
  return rows.map(row => ({
    id: row.id,
    status: row.status as CoverStatus,
    requester: { id: row.requesterId, name: row.requesterName },
    coverer: { id: row.covererId, name: row.covererName },
    rooms: row.rooms,
    requestedAt: row.requestedAt.toISOString(),
    respondedAt: iso(row.respondedAt),
    returnRequestedAt: iso(row.returnRequestedAt),
    endedAt: iso(row.endedAt),
  }))
}

export async function loadCoverInUnit(q: Queryable, coverId: string, unitId: string): Promise<CoverView | null> {
  const [cover] = await loadCoverViews(q, and(eq(coverPeriods.id, coverId), eq(coverPeriods.unitId, unitId)), 1)
  return cover ?? null
}
