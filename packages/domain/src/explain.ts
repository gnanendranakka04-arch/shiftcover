import { roomsAfterHandover, type Cover } from './coverage.ts'

/** A cover period as seen from the carer doing the covering. */
export type CoverSource = Cover & {
  /** The colleague whose rooms are covered (the person on a break). */
  requesterId: string
}

/** Why a carer currently receives alerts for a room. */
export type RoomReason =
  | { kind: 'regular' }
  | { kind: 'cover'; coverId: string; requesterId: string }

export type RoomCoverage = { room: number; reasons: RoomReason[] }

export type HandoverPreview = {
  /** The cover period that would end. */
  endingId: string
  /** Rooms the carer keeps after the period ends, with the reasons that still apply. */
  keep: RoomCoverage[]
  /** Rooms of the ending period that no other reason keeps. */
  giveBack: number[]
}

function sortedUnique(rooms: Iterable<number>): number[] {
  return [...new Set(rooms)].sort((a, b) => a - b)
}

/**
 * Every room the carer receives alerts for, each with every reason that applies now.
 * The room list always equals roomsAfterHandover(regular, covers, null).
 */
export function coverageByRoom(
  regular: readonly number[],
  covers: readonly CoverSource[],
): RoomCoverage[] {
  const regularSet = new Set(regular)
  return roomsAfterHandover(regular, covers, null).map(room => {
    const reasons: RoomReason[] = []
    if (regularSet.has(room)) reasons.push({ kind: 'regular' })
    for (const cover of covers) {
      if (cover.rooms.includes(room)) {
        reasons.push({ kind: 'cover', coverId: cover.id, requesterId: cover.requesterId })
      }
    }
    return { room, reasons }
  })
}

/**
 * Read-only preview of ending one cover period. Stored assignments are not touched.
 * An unknown ID changes nothing: every room is kept and nothing is given back.
 */
export function handoverPreview(
  regular: readonly number[],
  covers: readonly CoverSource[],
  endingId: string,
): HandoverPreview {
  const remaining = covers.filter(cover => cover.id !== endingId)
  const keptRooms = roomsAfterHandover(regular, covers, endingId)
  const keptSet = new Set(keptRooms)
  const byRoom = new Map(coverageByRoom(regular, remaining).map(entry => [entry.room, entry]))
  const ending = covers.find(cover => cover.id === endingId)
  return {
    endingId,
    keep: keptRooms.map(room => byRoom.get(room) ?? { room, reasons: [] }),
    giveBack: sortedUnique(ending?.rooms ?? []).filter(room => !keptSet.has(room)),
  }
}

/** Whether the carer would receive a simulated alert for one room, and why. */
export function explainRoom(
  room: number,
  regular: readonly number[],
  covers: readonly CoverSource[],
): { room: number; receives: boolean; reasons: RoomReason[] } {
  const entry = coverageByRoom(regular, covers).find(item => item.room === room)
  return { room, receives: entry !== undefined, reasons: entry?.reasons ?? [] }
}
