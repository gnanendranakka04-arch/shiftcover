/** Shared API shapes used by the server and the client. */

export type Role = 'carer' | 'lead'

export const COVER_STATUSES = ['requested', 'declined', 'active', 'return_pending', 'ended'] as const
export type CoverStatus = (typeof COVER_STATUSES)[number]

/** Statuses in which the coverer still receives alerts for the covered rooms. */
export const COVERING_STATUSES = ['active', 'return_pending'] as const satisfies readonly CoverStatus[]
/** Statuses that block the requester from opening another cover request. */
export const OPEN_STATUSES = ['requested', 'active', 'return_pending'] as const satisfies readonly CoverStatus[]

export const AUDIT_EVENTS = [
  'cover.requested',
  'cover.accepted',
  'cover.declined',
  'cover.return_requested',
  'cover.return_confirmed',
  'assignments.updated',
  'demo.reset',
] as const
export type AuditEvent = (typeof AUDIT_EVENTS)[number]

export type StaffRef = { id: string; name: string }

export type Me = StaffRef & { role: Role; unit: { id: string; name: string } }

export type ReasonView =
  | { kind: 'regular' }
  | { kind: 'cover'; coverId: string; requester: StaffRef }

export type RoomView = { room: number; reasons: ReasonView[] }

export type CoverView = {
  id: string
  status: CoverStatus
  requester: StaffRef
  coverer: StaffRef
  rooms: number[]
  requestedAt: string
  respondedAt: string | null
  returnRequestedAt: string | null
  endedAt: string | null
}

export type PreviewView = {
  coverId: string
  coverer: StaffRef
  requester: StaffRef
  /** Rooms the coverer has now. */
  current: number[]
  keep: RoomView[]
  giveBack: number[]
  /** Server fingerprint of the assignments and cover periods the preview was computed from. */
  version: string
  generatedAt: string
}

export type ColleagueView = StaffRef & { regularRooms: number[]; available: boolean }

export type CarerDashboard = {
  me: Me
  regularRooms: number[]
  rooms: RoomView[]
  colleagues: ColleagueView[]
  incoming: CoverView[]
  covering: CoverView[]
  myCover: CoverView | null
  serverTime: string
}

export type RoomCheck = { room: number; receives: boolean; reasons: ReasonView[] }

export type LeadCarerView = { staff: StaffRef; regularRooms: number[]; rooms: RoomView[] }

export type LeadOverview = {
  me: Me
  unitRooms: number[]
  carers: LeadCarerView[]
  openCovers: CoverView[]
  serverTime: string
}

export type AuditEntry = {
  id: string
  at: string
  actor: StaffRef
  event: AuditEvent
  coverId: string | null
  subject: StaffRef | null
  details: Record<string, unknown>
}

export type DemoIdentity = StaffRef & { role: Role; unitName: string; regularRooms: number[] }

export type SessionResponse = { token: string; expiresAt: string; me: Me }

export const ERROR_CODES = [
  'BAD_REQUEST',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'INVALID_TRANSITION',
  'STALE_PREVIEW',
  'ALREADY_DONE',
  'IDEMPOTENCY_KEY_REUSED',
  'DEMO_DISABLED',
  'INTERNAL',
] as const
export type ErrorCode = (typeof ERROR_CODES)[number]

export type ApiErrorBody = {
  error: {
    code: ErrorCode
    message: string
    preview?: PreviewView
    cover?: CoverView
  }
}
