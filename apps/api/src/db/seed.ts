import { sql } from 'drizzle-orm'
import type { Db, Tx } from './client.ts'
import { auditEvents, coverPeriods, idempotencyKeys, regularAssignments, rooms, staff, units } from './schema.ts'

/** Fictional demo data. No real people, rooms or organisations. */
export const DEMO_UNITS = [
  { id: 'north', name: 'North Unit (demo)', rooms: [10, 12, 14, 16, 18, 20, 22] },
  // A second unit with overlapping room numbers proves that data never leaks across units.
  { id: 'south', name: 'South Unit (demo)', rooms: [12, 14, 16, 18] },
] as const

export const DEMO_STAFF = [
  { id: 'asha', unitId: 'north', name: 'Asha', role: 'carer', regular: [12, 14] },
  { id: 'ben', unitId: 'north', name: 'Ben', role: 'carer', regular: [14, 16] },
  { id: 'cara', unitId: 'north', name: 'Cara', role: 'carer', regular: [16, 18] },
  { id: 'dana', unitId: 'north', name: 'Dana', role: 'lead', regular: [] },
  { id: 'eli', unitId: 'south', name: 'Eli', role: 'carer', regular: [12, 14] },
  { id: 'faye', unitId: 'south', name: 'Faye', role: 'lead', regular: [] },
] as const

/**
 * Restores the demo to its starting point inside the given transaction.
 * Clears cover periods, audit history and idempotency records, and resets regular rooms.
 * Sessions are kept so signed-in reviewers stay signed in.
 */
export async function resetDemoData(tx: Tx): Promise<void> {
  // Serialise concurrent resets.
  await tx.execute(sql`select pg_advisory_xact_lock(424242)`)
  await tx.delete(auditEvents)
  await tx.delete(idempotencyKeys)
  await tx.delete(coverPeriods)
  await tx.delete(regularAssignments)

  for (const unit of DEMO_UNITS) {
    await tx.insert(units).values({ id: unit.id, name: unit.name }).onConflictDoUpdate({
      target: units.id,
      set: { name: unit.name },
    })
    await tx
      .insert(rooms)
      .values(unit.rooms.map(number => ({ unitId: unit.id, number })))
      .onConflictDoNothing()
  }
  for (const person of DEMO_STAFF) {
    await tx
      .insert(staff)
      .values({ id: person.id, unitId: person.unitId, name: person.name, role: person.role })
      .onConflictDoUpdate({ target: staff.id, set: { name: person.name, role: person.role } })
    if (person.regular.length > 0) {
      await tx
        .insert(regularAssignments)
        .values(person.regular.map(room => ({ unitId: person.unitId, staffId: person.id, room })))
    }
  }
}

export async function seed(db: Db): Promise<void> {
  await db.transaction(tx => resetDemoData(tx))
}
