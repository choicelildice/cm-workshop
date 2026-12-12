/**
 * Sewing screenshots into one tall image: the geometry, kept free of the DOM
 * so it can be tested. Rendering to a canvas lives in renderSewn below.
 *
 * Pieces are stacked top to bottom at a common width (the widest piece, so no
 * piece is enlarged beyond its own pixels) and butted edge to edge. Each piece
 * after the first may overlap the one above it by `overlaps[i]` pixels, which
 * is how the strip a scrolling capture repeats (a sticky header, a row seen
 * twice) is hidden: the later piece is drawn on top. Overlap is clamped so a
 * piece can neither float off the previous one nor vanish behind it.
 *
 * The result is capped so the canvas stays within what browsers will allocate
 * and the stored data URL stays sane; everything scales down together.
 */
export interface Piece {
  width: number
  height: number
}

export interface SewLayout {
  /** Pixel size of the result. */
  width: number
  height: number
  /** Factor applied to the common-width geometry to stay under the caps (1 when uncapped). */
  scale: number
  /** Top edge and height of each piece in result pixels, in input order. */
  tops: number[]
  heights: number[]
}

export const MAX_SEWN_WIDTH = 2000
export const MAX_SEWN_HEIGHT = 8000

/** The widest piece: the width everything is scaled to before any cap. */
export function commonWidth(pieces: Piece[]): number {
  return pieces.reduce((w, p) => Math.max(w, p.width), 0)
}

/** Height of each piece once scaled to `width`, before any cap. */
export function scaledHeights(pieces: Piece[], width: number): number[] {
  return pieces.map((p) => (p.width > 0 ? (p.height * width) / p.width : 0))
}

/**
 * The most a piece may overlap the one above it: the shorter of the two, so
 * neither disappears entirely.
 */
export function maxOverlap(prevHeight: number, height: number): number {
  return Math.max(0, Math.min(prevHeight, height))
}

/**
 * `cap` false gives the uncapped common-width geometry, which is what a
 * preview scales from; the result itself is always laid out capped.
 */
export function layoutSewn(pieces: Piece[], overlaps: number[] = [], cap = true): SewLayout {
  if (pieces.length === 0) return { width: 0, height: 0, scale: 1, tops: [], heights: [] }
  const width = commonWidth(pieces)
  const heights = scaledHeights(pieces, width)
  const tops: number[] = []
  let y = 0
  heights.forEach((h, i) => {
    if (i > 0) {
      const wanted = Number.isFinite(overlaps[i]) ? overlaps[i] : 0
      y -= Math.min(Math.max(0, wanted), maxOverlap(heights[i - 1], h))
    }
    tops.push(y)
    y += h
  })
  const total = y
  const scale = cap ? Math.min(1, MAX_SEWN_WIDTH / width, total > 0 ? MAX_SEWN_HEIGHT / total : 1) : 1
  return {
    width: Math.round(width * scale),
    height: Math.round(total * scale),
    scale,
    tops: tops.map((t) => Math.round(t * scale)),
    heights: heights.map((h) => Math.round(h * scale)),
  }
}

/** Above this many pixels the result is JPEG; a PNG of that size runs to tens of MB. */
export const JPEG_ABOVE_PIXELS = 4_000_000

/**
 * Draws the pieces into one image at the given layout and returns a data URL.
 * PNG keeps screenshots crisp; a large result (many pieces, a long page) is
 * JPEG instead, far smaller and still fine for reading a page. Decided from
 * the pixel area, so the PNG is never encoded only to be measured and thrown
 * away.
 *
 * A browser that refuses the canvas (too large for the device, out of
 * memory) does not throw from toDataURL: it returns "data:,". That is treated
 * as a failure here so the pieces are never replaced by an empty frame.
 */
export function renderSewn(images: CanvasImageSource[], layout: SewLayout): string {
  const canvas = document.createElement('canvas')
  canvas.width = layout.width
  canvas.height = layout.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not draw the sewn image.')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  images.forEach((img, i) => {
    ctx.drawImage(img, 0, layout.tops[i], layout.width, layout.heights[i])
  })
  const jpeg = layout.width * layout.height > JPEG_ABOVE_PIXELS
  const dataUrl = jpeg ? canvas.toDataURL('image/jpeg', 0.9) : canvas.toDataURL('image/png')
  if (!dataUrl.startsWith('data:image/') || dataUrl.length < 64) {
    throw new Error('The sewn image was too large for this browser to render. Nothing was changed.')
  }
  return dataUrl
}

/** What a sewn image needs to know about one input to put the originals back. */
export interface SewInput<P> {
  id: string
  label: string
  position: { x: number; y: number }
  /** The card width, when the input had been resized. */
  width?: number
  /** Set when this input is itself a sewn image: its own recorded pieces. */
  pieces?: P[]
}

/**
 * The record a new sewn image carries, flattened: an input that is itself a
 * sewn image contributes its original pieces, not itself, so unsewing always
 * returns the true screenshots however many times they were sewn, and their
 * blobs stay referenced. Each input's first piece takes the overlap chosen in
 * the dialog; the pieces inside a sewn input keep their own overlaps, scaled
 * by how much that input was resized in the new result (`scales[i]`, result
 * pixels per input pixel), so a later "Edit seams" sees them in one unit.
 */
export function flattenSewnRecord<P extends { overlap: number; position: { x: number; y: number } }>(
  inputs: SewInput<P>[],
  overlaps: number[],
  scales: number[]
): (P | { id: string; label: string; position: { x: number; y: number }; overlap: number; width?: number })[] {
  const record: (P | { id: string; label: string; position: { x: number; y: number }; overlap: number; width?: number })[] = []
  inputs.forEach((input, i) => {
    const outer = overlaps[i] ?? 0
    if (input.pieces?.length) {
      input.pieces.forEach((q, k) => {
        record.push({ ...q, position: { ...q.position }, overlap: k === 0 ? outer : Math.round(q.overlap * (scales[i] ?? 1)) })
      })
    } else {
      record.push({ id: input.id, label: input.label, position: { ...input.position }, overlap: outer, ...(input.width ? { width: input.width } : {}) })
    }
  })
  return record
}
