/**
 * The arithmetic of reordering a field by its grip, kept apart from the
 * pointer handling so it can be tested on its own. Distances are in the
 * card's own pixels (screen pixels divided by the board's zoom), and every
 * row is taken to be the height of the one being dragged.
 */

/** Movement in screen pixels before a press on the grip becomes a drag. */
export const GRIP_DRAG_THRESHOLD = 4

/** The slot the dragged row would drop into: the nearest one, kept inside the list. */
export function reorderTarget(from: number, dy: number, rowHeight: number, count: number): number {
  if (count <= 0 || rowHeight <= 0) return from
  return Math.max(0, Math.min(count - 1, Math.round(from + dy / rowHeight)))
}

/** How far the dragged row is drawn from its own slot: it follows the pointer but stays within the list. */
export function liftedOffset(from: number, dy: number, rowHeight: number, count: number): number {
  return Math.max(-from * rowHeight, Math.min((count - 1 - from) * rowHeight, dy))
}

/** How far another row slides to open the gap: one row towards the dragged row's old slot, or not at all. */
export function rowShift(index: number, from: number, to: number, rowHeight: number): number {
  if (from < to && index > from && index <= to) return -rowHeight
  if (from > to && index < from && index >= to) return rowHeight
  return 0
}

/**
 * The index Canvas's onReorderField expects for a move from `from` to final
 * position `to`: it is measured against the list before the field is taken
 * out, so a move down counts the slot below the target. Null when the field
 * stays where it is, so a drop on its own slot changes nothing.
 */
export function reorderIndex(from: number, to: number): number | null {
  if (to === from) return null
  return to > from ? to + 1 : to
}
