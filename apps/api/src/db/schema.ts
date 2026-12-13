import { sql } from 'drizzle-orm'
import {
  bigserial,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

const now = () => timestamp({ withTimezone: true, mode: 'date' }).notNull().defaultNow()

export const units = pgTable('units', {
  id: text().primaryKey(),
  name: text().notNull(),
})

export const staff = pgTable(
  'staff',
  {
    id: text().primaryKey(),
    unitId: text('unit_id').notNull().references(() => units.id),
    name: text().notNull(),
    role: text().notNull(),
  },
  table => [
    // Lets other tables prove a staff member belongs to the same unit with a composite foreign key.
    unique('staff_id_unit_unique').on(table.id, table.unitId),
    check('staff_role_check', sql`${table.role} in ('carer', 'lead')`),
  ],
)

export const rooms = pgTable(
  'rooms',
  {
    unitId: text('unit_id').notNull().references(() => units.id),
    number: integer().notNull(),
  },
  table => [
    primaryKey({ columns: [table.unitId, table.number] }),
    check('rooms_number_check', sql`${table.number} between 1 and 9999`),
  ],
)

export const regularAssignments = pgTable(
  'regular_assignments',
  {
    unitId: text('unit_id').notNull(),
    staffId: text('staff_id').notNull(),
    room: integer().notNull(),
    assignedAt: now(),
  },
  table => [
    primaryKey({ columns: [table.staffId, table.room] }),
    foreignKey({ columns: [table.staffId, table.unitId], foreignColumns: [staff.id, staff.unitId] }).onDelete('cascade'),
    foreignKey({ columns: [table.unitId, table.room], foreignColumns: [rooms.unitId, rooms.number] }),
  ],
)

export const coverPeriods = pgTable(
  'cover_periods',
  {
    id: uuid().primaryKey().defaultRandom(),
    unitId: text('unit_id').notNull(),
    requesterId: text('requester_id').notNull(),
    covererId: text('coverer_id').notNull(),
    status: text().notNull(),
    requestedAt: now(),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    returnRequestedAt: timestamp('return_requested_at', { withTimezone: true }),
    returnPreviewVersion: text('return_preview_version'),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  table => [
    foreignKey({ columns: [table.requesterId, table.unitId], foreignColumns: [staff.id, staff.unitId] }),
    foreignKey({ columns: [table.covererId, table.unitId], foreignColumns: [staff.id, staff.unitId] }),
    check('cover_not_self', sql`${table.requesterId} <> ${table.covererId}`),
    check(
      'cover_status_check',
      sql`${table.status} in ('requested', 'declined', 'active', 'return_pending', 'ended')`,
    ),
    // Each status carries exactly the timestamps that the transitions into it record.
    check(
      'cover_status_timestamps',
      sql`(${table.status} = 'requested' and ${table.respondedAt} is null)
        or (${table.status} = 'declined' and ${table.respondedAt} is not null and ${table.returnRequestedAt} is null)
        or (${table.status} = 'active' and ${table.respondedAt} is not null and ${table.returnRequestedAt} is null and ${table.endedAt} is null)
        or (${table.status} = 'return_pending' and ${table.returnRequestedAt} is not null and ${table.endedAt} is null)
        or (${table.status} = 'ended' and ${table.returnRequestedAt} is not null and ${table.endedAt} is not null)`,
    ),
    // A carer can have only one open request or cover at a time.
    uniqueIndex('cover_one_open_per_requester')
      .on(table.requesterId)
      .where(sql`${table.status} in ('requested', 'active', 'return_pending')`),
    index('cover_coverer_status_idx').on(table.covererId, table.status),
    index('cover_unit_idx').on(table.unitId),
  ],
)

export const coverRooms = pgTable(
  'cover_rooms',
  {
    coverId: uuid('cover_id').notNull().references(() => coverPeriods.id, { onDelete: 'cascade' }),
    unitId: text('unit_id').notNull(),
    room: integer().notNull(),
  },
  table => [
    primaryKey({ columns: [table.coverId, table.room] }),
    foreignKey({ columns: [table.unitId, table.room], foreignColumns: [rooms.unitId, rooms.number] }),
  ],
)

export const auditEvents = pgTable(
  'audit_events',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    unitId: text('unit_id').notNull(),
    actorId: text('actor_id').notNull(),
    event: text().notNull(),
    coverId: uuid('cover_id').references(() => coverPeriods.id),
    subjectStaffId: text('subject_staff_id'),
    details: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    createdAt: now(),
  },
  table => [
    foreignKey({ columns: [table.actorId, table.unitId], foreignColumns: [staff.id, staff.unitId] }),
    foreignKey({ columns: [table.subjectStaffId, table.unitId], foreignColumns: [staff.id, staff.unitId] }),
    check(
      'audit_event_check',
      sql`${table.event} in ('cover.requested', 'cover.accepted', 'cover.declined', 'cover.return_requested', 'cover.return_confirmed', 'assignments.updated', 'demo.reset')`,
    ),
    // Each cover transition can succeed only once, so a retry can never add a second success event.
    uniqueIndex('audit_one_transition_per_cover')
      .on(table.coverId, table.event)
      .where(sql`${table.coverId} is not null`),
    index('audit_unit_created_idx').on(table.unitId, table.createdAt),
  ],
)

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    actorId: text('actor_id').notNull().references(() => staff.id, { onDelete: 'cascade' }),
    key: text().notNull(),
    route: text().notNull(),
    requestHash: text('request_hash').notNull(),
    statusCode: integer('status_code'),
    response: jsonb(),
    createdAt: now(),
  },
  table => [
    primaryKey({ columns: [table.actorId, table.key] }),
    check('idempotency_key_length', sql`char_length(${table.key}) between 8 and 128`),
  ],
)

export const sessions = pgTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    staffId: text('staff_id').notNull().references(() => staff.id, { onDelete: 'cascade' }),
    createdAt: now(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  table => [index('sessions_staff_idx').on(table.staffId)],
)
