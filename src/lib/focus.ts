/**
 * Focus: a view of a board that fades every content type outside it. It is
 * held as the types left out, so a type that arrives while it is on, by any
 * path (the bar, a duplicate, a paste, an import, an undo), joins it rather
 * than arriving faded. Only content types take part; stickies and images are
 * never faded and never counted.
 */

/** The types to leave out when focusing on `focused`: every other type on the board. */
export function leaveOut(boardTypeIds: string[], focused: string[]): Set<string> {
  const keep = new Set(focused)
  return new Set(boardTypeIds.filter((id) => !keep.has(id)))
}

/** `outside` with `ids` taken out of it, so they join the focus. */
export function join(outside: Set<string>, ids: string[]): Set<string> {
  if (!ids.some((id) => outside.has(id))) return outside
  const next = new Set(outside)
  for (const id of ids) next.delete(id)
  return next
}

export interface FocusView {
  /** The types on the board that are faded. */
  faded: Set<string>
  /** How many types on the board are in the focus. */
  focused: number
  /** How many types are on the board. */
  total: number
}

/**
 * What the focus shows on a board whose types are `boardTypeIds`. An id left
 * out that is no longer on the board (a deleted type) counts for nothing, but
 * stays in `outside`, so an undo brings that type back faded.
 */
export function viewFocus(boardTypeIds: string[], outside: Set<string>): FocusView {
  const faded = new Set(boardTypeIds.filter((id) => outside.has(id)))
  return { faded, focused: boardTypeIds.length - faded.size, total: boardTypeIds.length }
}
