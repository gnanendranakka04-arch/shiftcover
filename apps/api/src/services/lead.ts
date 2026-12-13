import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { OPEN_STATUSES, type AuditEntry, type AuditEvent, type LeadCarerView } from '@shiftcover/domain'
import type { Tx } from '../db/client.ts'
import { auditEvents, coverPeriods, regularAssignments, rooms, staff } from '../db/schema.ts'
import { badRequest, forbidden, notFound } from '../errors.ts'
import type { Actor } from './auth.ts'
import { lockStaff, writeAudit } from './covers.ts'
import { currentRoomViews, loadCarerState, loadCoverViews, loadRegularRooms, type Queryable } from './state.ts'

export function requireLead(actor: Actor): void {
  if (actor.role !== 'lead') throw forbidden('Only the shift lead can do that.')
}

export async function loadUnitRooms(q: Queryable, unitId: string): Promise<number[]> {
  const rows = await q.select({ number: rooms.number }).from(rooms).where(eq(rooms.unitId, unitId)).orderBy(asc(rooms.number))
  return rows.map(row => row.number)
}

export async function loadUnitCarers(q: Queryable, unitId: string) {
  return q
    .select({ id: staff.id, name: staff.name })
    .from(staff)
    .where(and(eq(staff.unitId, unitId), eq(staff.role, 'carer')))
    .orderBy(asc(staff.name))
}

export async function leadCarerViews(q: Queryable, unitId: string): Promise<LeadCarerView[]> {
  const carers = await loadUnitCarers(q, unitId)
  // Sequential on purpose: q may be a transaction, and one connection runs one query at a time.
  const views: LeadCarerView[] = []
  for (const carer of carers) {
    const state = await loadCarerState(q, carer.id)
    views.push({ staff: carer, regularRooms: state.regular, rooms: currentRoomViews(state) })
  }
  return views
}

export async function openCoversInUnit(q: Queryable, unitId: string) {
  return loadCoverViews(q, and(eq(coverPeriods.unitId, unitId), inArray(coverPeriods.status, [...OPEN_STATUSES])))
}

/**
 * Replaces one carer's regular rooms. Cover periods are separate rows and are never touched,
 * so a carer keeps every room they are covering even if a regular room is removed.
 */
export async function setRegularRooms(
  tx: Tx,
  actor: Actor,
  staffId: string,
  nextRooms: number[],
): Promise<{ staffId: string; regularRooms: number[]; changed: boolean }> {
  requireLead(actor)
  const [target] = await tx
    .select({ id: staff.id, role: staff.role })
    .from(staff)
    .where(and(eq(staff.id, staffId), eq(staff.unitId, actor.unitId)))
  if (!target || target.role !== 'carer') throw notFound('That carer was not found in your unit.')

  const unitRooms = new Set(await loadUnitRooms(tx, actor.unitId))
  const unknown = nextRooms.filter(room => !unitRooms.has(room))
  if (unknown.length > 0) throw badRequest(`These rooms are not in your unit: ${unknown.join(', ')}.`)

  await lockStaff(tx, [staffId])
  const before = await loadRegularRooms(tx, staffId)
  if (JSON.stringify(before) === JSON.stringify(nextRooms)) {
    return { staffId, regularRooms: before, changed: false }
  }
  await tx.delete(regularAssignments).where(eq(regularAssignments.staffId, staffId))
  if (nextRooms.length > 0) {
    await tx.insert(regularAssignments).values(nextRooms.map(room => ({ unitId: actor.unitId, staffId, room })))
  }
  await writeAudit(tx, actor, 'assignments.updated', {
    subjectStaffId: staffId,
    details: { before, after: nextRooms },
  })
  return { staffId, regularRooms: nextRooms, changed: true }
}

const actorStaff = alias(staff, 'actor')
const subjectStaff = alias(staff, 'subject')

export async function loadAudit(q: Queryable, actor: Actor, limit: number): Promise<AuditEntry[]> {
  requireLead(actor)
  const rows = await q
    .select({
      id: auditEvents.id,
      at: auditEvents.createdAt,
      event: auditEvents.event,
      coverId: auditEvents.coverId,
      details: auditEvents.details,
      actorId: actorStaff.id,
      actorName: actorStaff.name,
      subjectId: subjectStaff.id,
      subjectName: subjectStaff.name,
    })
    .from(auditEvents)
    .innerJoin(actorStaff, eq(actorStaff.id, auditEvents.actorId))
    .leftJoin(subjectStaff, eq(subjectStaff.id, auditEvents.subjectStaffId))
    .where(eq(auditEvents.unitId, actor.unitId))
    .orderBy(desc(auditEvents.id))
    .limit(limit)
  return rows.map(row => ({
    id: String(row.id),
    at: row.at.toISOString(),
    actor: { id: row.actorId, name: row.actorName },
    event: row.event as AuditEvent,
    coverId: row.coverId,
    subject: row.subjectId && row.subjectName ? { id: row.subjectId, name: row.subjectName } : null,
    details: row.details,
  }))
}
