/**
 * Which nodes a box selection takes. React Flow's own test takes anything the
 * box touches by even a pixel, and counts a node it has not measured yet as
 * inside every box; on a dense board that selects cards nobody pointed at (a
 * tall card's bottom tucked under the card below; unmeasured cards anywhere),
 * and the selection rectangle stretches to cover them. The board replaces that
 * result with this rule when a box selection ends.
 *
 * A node counts when the box overlaps its header strip, or covers at least
 * MIN_COVER of its area. A node with no usable position or size is never
 * taken.
 */

export interface BoxNode {
  id: string
  x: number
  y: number
  /** Undefined or zero when no size is known by any route; such a node is never taken. */
  width?: number
  height?: number
}

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** The strip at the top of a card that holds its name; a box touching it means the card. */
export const HEADER_HEIGHT = 26
/** Share of a node's area the box must cover when it misses the header. */
export const MIN_COVER = 0.2

function overlap(ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number): number {
  const w = Math.min(ax + aw, bx + bw) - Math.max(ax, bx)
  const h = Math.min(ay + ah, by + bh) - Math.max(ay, by)
  return w > 0 && h > 0 ? w * h : 0
}

export function nodesInBox(nodes: BoxNode[], box: Box): string[] {
  // A box dragged up or left arrives with negative extent
  const bx = box.width < 0 ? box.x + box.width : box.x
  const by = box.height < 0 ? box.y + box.height : box.y
  const bw = Math.abs(box.width), bh = Math.abs(box.height)
  const taken: string[] = []
  for (const n of nodes) {
    const w = n.width ?? 0, h = n.height ?? 0
    if (!Number.isFinite(n.x) || !Number.isFinite(n.y) || !(w > 0) || !(h > 0)) continue
    const header = overlap(bx, by, bw, bh, n.x, n.y, w, Math.min(HEADER_HEIGHT, h))
    const covered = overlap(bx, by, bw, bh, n.x, n.y, w, h)
    if (header > 0 || covered >= MIN_COVER * w * h) taken.push(n.id)
  }
  return taken
}
