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

export function layoutSewn(pieces: Piece[], overlaps: number[] = []): SewLayout {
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
  const scale = Math.min(1, MAX_SEWN_WIDTH / width, total > 0 ? MAX_SEWN_HEIGHT / total : 1)
  return {
    width: Math.round(width * scale),
    height: Math.round(total * scale),
    scale,
    tops: tops.map((t) => Math.round(t * scale)),
    heights: heights.map((h) => Math.round(h * scale)),
  }
}

/** Above this many characters of PNG, the result is re-encoded as JPEG. */
export const PNG_DATA_URL_LIMIT = 3_500_000

/**
 * Draws the pieces into one image at the given layout and returns a data URL.
 * PNG keeps screenshots crisp; a very tall result that would make a huge PNG
 * (photographic captures, many pieces) falls back to JPEG, which is far
 * smaller for that content and still fine for reading a page.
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
  const png = canvas.toDataURL('image/png')
  return png.length > PNG_DATA_URL_LIMIT ? canvas.toDataURL('image/jpeg', 0.9) : png
}
