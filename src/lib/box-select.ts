/**
 * Which nodes a box selection takes: any node the box overlaps, judged from
 * the board's own geometry. React Flow's own test also counts a node it has
 * not measured yet as inside every box, wherever it is; that is the suspected
 * cause of a box selecting cards far from it. The board computes the result
 * itself, both while the box is drawn and when it is released, so what
 * highlights is what ends up selected. A node with no usable position or size
 * is never taken.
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

export function nodesInBox(nodes: BoxNode[], box: Box): string[] {
  // A box dragged up or left arrives with negative extent
  const bx = box.width < 0 ? box.x + box.width : box.x
  const by = box.height < 0 ? box.y + box.height : box.y
  const bw = Math.abs(box.width), bh = Math.abs(box.height)
  const taken: string[] = []
  for (const n of nodes) {
    const w = n.width ?? 0, h = n.height ?? 0
    if (!Number.isFinite(n.x) || !Number.isFinite(n.y) || !(w > 0) || !(h > 0)) continue
    if (Math.min(bx + bw, n.x + w) > Math.max(bx, n.x) && Math.min(by + bh, n.y + h) > Math.max(by, n.y)) taken.push(n.id)
  }
  return taken
}
