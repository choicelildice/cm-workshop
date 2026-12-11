'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { X, Loader2 } from 'lucide-react'
import { layoutSewn, maxOverlap, renderSewn } from '@/lib/sew'

export interface SewPiece {
  id: string
  label: string
  imageUrl: string
}

interface Props {
  /** Top to bottom, already in the order they will be joined. */
  pieces: SewPiece[]
  /**
   * The joined image as a data URL, each piece's overlap in the result's
   * pixels, and each piece's scale (result pixels per piece pixel).
   */
  onConfirm: (result: { dataUrl: string; overlaps: number[]; scales: number[] }) => void
  onCancel: () => void
}

/** Width the stack is previewed at; the result keeps the pieces' own pixels. */
const PREVIEW_WIDTH = 360

/**
 * Joins screenshots of one page, captured while scrolling, into a single tall
 * image. The pieces are shown stacked at a common width; every piece after
 * the first can be dragged up over the one above it to hide the strip both
 * captures contain (a sticky header, the row that was still on screen), and
 * the seam line shows where the join sits. Nothing is guessed from pixels:
 * the person who took the screenshots knows where the repeat is.
 */
export default function SewDialog({ pieces, onConfirm, onCancel }: Props) {
  const [images, setImages] = useState<HTMLImageElement[] | null>(null)
  // What went wrong, shown in place of the preview
  const [failed, setFailed] = useState<string | null>(null)
  // Overlap of each piece with the one above, in common-width pixels
  const [overlaps, setOverlaps] = useState<number[]>(() => pieces.map(() => 0))
  const [active, setActive] = useState<number | null>(null)
  const [rendering, setRendering] = useState(false)

  useEffect(() => {
    let cancelled = false
    Promise.all(
      pieces.map(
        (p) =>
          new Promise<HTMLImageElement>((resolve, reject) => {
            if (!p.imageUrl) { reject(new Error(p.label)); return }
            const img = new Image()
            img.onload = () => resolve(img)
            img.onerror = () => reject(new Error(p.label))
            img.src = p.imageUrl
          })
      )
    )
      .then((loaded) => { if (!cancelled) setImages(loaded) })
      .catch(() => { if (!cancelled) setFailed('One of these images could not be read.') })
    return () => { cancelled = true }
  }, [pieces])

  const sizes = useMemo(
    () => (images ?? []).map((img) => ({ width: img.naturalWidth, height: img.naturalHeight })),
    [images]
  )
  const layout = useMemo(() => layoutSewn(sizes, overlaps), [sizes, overlaps])
  // Preview geometry: the same stack before the result cap, scaled to the
  // preview width, so overlaps stay in common-width pixels
  const preview = useMemo(() => layoutSewn(sizes, overlaps, false), [sizes, overlaps])
  const heights = preview.heights
  const previewScale = preview.width > 0 ? PREVIEW_WIDTH / preview.width : 1

  const clampOverlap = useCallback(
    (i: number, value: number) => Math.min(Math.max(0, value), maxOverlap(heights[i - 1] ?? 0, heights[i] ?? 0)),
    [heights]
  )
  const nudge = useCallback(
    (i: number, delta: number) => {
      setOverlaps((prev) => prev.map((o, k) => (k === i ? clampOverlap(i, o + delta) : o)))
    },
    [clampOverlap]
  )

  // Drag a piece: the overlap follows the pointer, in common-width pixels
  const drag = useRef<{ index: number; startY: number; startOverlap: number } | null>(null)
  const onPointerDown = (i: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (i === 0 || e.button !== 0) return
    drag.current = { index: i, startY: e.clientY, startOverlap: overlaps[i] }
    setActive(i)
    e.currentTarget.setPointerCapture(e.pointerId)
    e.preventDefault()
  }
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    // Moving the pointer up increases the overlap
    const value = d.startOverlap + (d.startY - e.clientY) / previewScale
    setOverlaps((prev) => prev.map((o, k) => (k === d.index ? clampOverlap(d.index, value) : o)))
  }
  const onPointerUp = () => { drag.current = null }

  // The key listener is registered once and reads what changes through refs.
  // Registered per render it was torn down and re-added whenever the parent
  // re-rendered, and a listener added while a key event is being dispatched
  // misses that event: an earlier Escape handler on the board updated state,
  // the parent re-rendered mid-dispatch, and the dialog never saw its Escape.
  const onCancelRef = useRef(onCancel)
  const activeRef = useRef(active)
  const nudgeRef = useRef(nudge)
  useLayoutEffect(() => { onCancelRef.current = onCancel })
  useLayoutEffect(() => { activeRef.current = active })
  useLayoutEffect(() => { nudgeRef.current = nudge })
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') { onCancelRef.current(); return }
      const current = activeRef.current
      if (current === null || current === 0) return
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        const step = (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1)
        nudgeRef.current(current, step)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function confirm() {
    if (!images || rendering) return
    setRendering(true)
    // Let the button repaint before a large canvas is drawn
    setTimeout(() => {
      try {
        onConfirm({
          dataUrl: renderSewn(images, layout),
          overlaps: overlaps.map((o, i) => (i === 0 ? 0 : Math.round(clampOverlap(i, o) * layout.scale))),
          scales: images.map((img, i) => (img.naturalHeight > 0 ? layout.heights[i] / img.naturalHeight : 1)),
        })
      } catch (err) {
        setFailed(err instanceof Error ? err.message : 'The sewn image could not be drawn.')
        setRendering(false)
      }
    }, 0)
  }

  const capped = layout.scale < 1

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onCancel}>
      <div
        className="bg-white rounded-xl shadow-2xl w-full p-5 relative flex flex-col"
        style={{ maxWidth: PREVIEW_WIDTH + 40 + 24, maxHeight: '90vh' }}
        onClick={(e) => e.stopPropagation()}
        data-testid="sew-dialog"
      >
        <button className="absolute top-3 right-3 text-gray-400 hover:text-gray-700 transition-colors" onClick={onCancel} title="Cancel">
          <X size={16} />
        </button>
        <h2 className="text-base font-bold text-gray-900 mb-1">Sew {pieces.length} screenshots into one</h2>
        <p className="text-xs text-gray-500 mb-3">
          Drag a piece up to hide the strip it repeats from the one above. Arrow keys nudge a selected piece,
          Shift for 10px.
        </p>

        {failed ? (
          <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{failed}</p>
        ) : !images ? (
          <p className="text-sm text-gray-500 flex items-center gap-2 py-6 justify-center">
            <Loader2 size={14} className="animate-spin" /> Preparing {pieces.length} screenshots…
          </p>
        ) : (
          <div className="overflow-y-auto rounded-lg border border-gray-200 bg-gray-50 p-3" style={{ maxHeight: '60vh' }}>
            <div
              className="relative mx-auto"
              style={{ width: PREVIEW_WIDTH, height: preview.height * previewScale }}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            >
              {pieces.map((p, i) => (
                <div
                  key={p.id}
                  data-testid={`sew-piece-${i}`}
                  tabIndex={0}
                  onFocus={() => setActive(i)}
                  onPointerDown={onPointerDown(i)}
                  className={`absolute left-0 select-none outline-none ${i === 0 ? '' : 'cursor-ns-resize'}`}
                  style={{
                    top: preview.tops[i] * previewScale,
                    width: PREVIEW_WIDTH,
                    height: heights[i] * previewScale,
                    zIndex: i + 1,
                    boxShadow: active === i ? '0 0 0 2px #1773eb' : undefined,
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- a data URL being arranged; nothing for next/image to optimise */}
                  <img src={p.imageUrl} alt={p.label} draggable={false} className="block w-full h-full" />
                  {i > 0 && (
                    <div className="absolute inset-x-0 top-0 border-t-2 border-dashed border-blue-500 pointer-events-none">
                      {/* The number only where there is something to say: a seam that has been moved, or the piece being worked on */}
                      {(overlaps[i] > 0 || active === i) && (
                        <span className="absolute right-1 -top-5 text-[10px] font-semibold text-blue-700 bg-white/90 rounded px-1">
                          {Math.round(overlaps[i])}px overlap
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 mt-4">
          <p className="text-[11px] text-gray-500" data-testid="sew-size">
            {images ? `${layout.width} × ${layout.height} px${capped ? ', scaled to fit' : ''}` : ''}
          </p>
          <div className="flex gap-2">
            <button className="px-3 py-1.5 rounded-lg text-sm text-gray-600 hover:bg-gray-100 transition-colors" onClick={onCancel}>
              Cancel
            </button>
            <button
              className="px-4 py-1.5 rounded-lg text-sm font-medium text-white disabled:opacity-50 flex items-center gap-2"
              style={{ backgroundColor: '#1773eb' }}
              disabled={!images || rendering}
              onClick={confirm}
            >
              {rendering && <Loader2 size={13} className="animate-spin" />}
              Sew
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
