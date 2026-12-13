import { z } from 'zod'

/** Room numbers sent by clients: whole numbers, no duplicates, sorted by the server. */
export const RoomList = z
  .array(z.number().int().min(1).max(9999))
  .max(50)
  .refine(rooms => new Set(rooms).size === rooms.length, 'Rooms must not repeat.')
  .transform(rooms => [...rooms].sort((a, b) => a - b))

export const StaffIdParam = z.object({ staffId: z.string().regex(/^[a-z0-9-]{1,40}$/, 'Unknown staff ID.') })
export const CoverIdParam = z.object({ coverId: z.uuid('Unknown cover ID.') })
export const RoomParam = z.object({ room: z.coerce.number().int().min(1).max(9999) })

export const DemoSignInBody = z.object({ staffId: z.string().min(1).max(40) }).strict()
export const CreateCoverBody = z
  .object({ covererId: z.string().min(1).max(40), rooms: RoomList.refine(r => r.length > 0, 'Choose at least one room.') })
  .strict()
export const PreviewVersionBody = z.object({ previewVersion: z.string().regex(/^[a-f0-9]{16}$/) }).strict()
export const EmptyBody = z.object({}).strict().nullish()
export const RegularRoomsBody = z.object({ rooms: RoomList }).strict()
export const AuditQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) })

export const IdempotencyKey = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,128}$/, 'Idempotency-Key must be 8 to 128 letters, digits, "-" or "_".')
