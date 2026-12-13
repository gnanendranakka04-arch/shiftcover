/**
 * A synthetic room number is unique within one demo unit.
 * Pass a single carer's current regular assignments and all active covers,
 * including those awaiting return. A null ID shows the current selection.
 * A specific ID previews the selection if that period alone were to end.
 * The server owns permission checks and decides when an end is confirmed.
 */
export type Cover = { id: string; rooms: readonly number[] }

export function roomsAfterHandover(
  regular: readonly number[],
  active: readonly Cover[],
  confirmedId: string | null
): number[] {
  const keep = new Set(regular)
  for (const cover of active) {
    if (cover.id === confirmedId) continue
    for (const room of cover.rooms) keep.add(room)
  }
  return [...keep].sort((a, b) => a - b)
}
