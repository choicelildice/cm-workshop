'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, X } from 'lucide-react'
import { TOUR_STEPS, markTourSeen } from '@/lib/tour'

interface Props {
  onClose: () => void
}

interface Box { top: number; left: number; width: number; height: number }

const CARD_W = 320
const GAP = 12
const PAD = 6

export default function TourGuide({ onClose }: Props) {
  const [i, setI] = useState(0)
  const [box, setBox] = useState<Box | null>(null)
  /** The step's item has moved into the bar's More menu at this width. */
  const [inMore, setInMore] = useState(false)
  const [cardH, setCardH] = useState(0)
  const cardRef = useRef<HTMLDivElement>(null)

  const step = TOUR_STEPS[i]
  const isLast = i === TOUR_STEPS.length - 1

  const finish = useCallback(() => {
    markTourSeen()
    onClose()
  }, [onClose])

  // Measure the spotlight target. useLayoutEffect so the card never paints at
  // a stale position first. The box is state set from inside the effect on
  // purpose: it comes from getBoundingClientRect, which only exists after
  // layout.
  //
  // A target with no size counts as absent. An absent target that the bar's
  // More menu holds at this width spotlights More instead; any other absent
  // target (e.g. an empty board) gets a centred card. The target is looked up
  // again on every measure, since a resize can move an item into or out of
  // More, which the bar settles a frame after the resize event.
  /* eslint-disable react-hooks/set-state-in-effect -- measured from the DOM, see above */
  useLayoutEffect(() => {
    const target = step.target
    if (!target) {
      setBox(null)
      setInMore(false)
      return
    }
    const sized = (el: Element | null) => {
      const r = el?.getBoundingClientRect()
      return r && r.width > 0 && r.height > 0 ? r : null
    }
    const measure = () => {
      let r = sized(document.querySelector(`[data-tour="${target}"]`))
      let viaMore = false
      if (!r) {
        const more = document.querySelector('[data-tour="more"]')
        if (more?.getAttribute('data-more-holds')?.split(' ').includes(target)) {
          r = sized(more)
          viaMore = !!r
        }
      }
      setBox(r ? { top: r.top, left: r.left, width: r.width, height: r.height } : null)
      setInMore(viaMore)
    }
    let frame = 0
    const onResize = () => {
      measure()
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => { frame = requestAnimationFrame(measure) })
    }
    measure()
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', measure, true)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', measure, true)
    }
  }, [step.target, i])
  /* eslint-enable react-hooks/set-state-in-effect */

  // Card height drives both clamps, and changes per step as the body text
  // length changes, so re-measure whenever the step does.
  useLayoutEffect(() => {
    if (cardRef.current) setCardH(cardRef.current.offsetHeight)
  }, [i])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') finish()
      if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault()
        if (isLast) finish()
        else setI((n) => n + 1)
      }
      if (e.key === 'ArrowLeft') setI((n) => Math.max(0, n - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isLast, finish])

  /**
   * Card position in absolute coordinates, clamped to the viewport.
   *
   * Both axes are clamped against the card's *measured* height. An earlier
   * version guessed 200px and skipped the vertical clamp for top-placed cards,
   * which pushed the card off-screen for tall targets like the full-height
   * field library sidebar.
   */
  function cardStyle(): React.CSSProperties {
    const h = cardH || 200
    if (!box) {
      return {
        top: Math.max(GAP, (window.innerHeight - h) / 2),
        left: Math.max(GAP, (window.innerWidth - CARD_W) / 2),
        width: CARD_W,
      }
    }

    const place = step.placement ?? 'bottom'
    let top: number
    let left = box.left

    if (place === 'right' || place === 'left') {
      // Centre on the target rather than aligning to its top: a sidebar spans
      // the viewport, so its top edge is a poor anchor.
      top = box.top + box.height / 2 - h / 2
      left = place === 'right' ? box.left + box.width + GAP : box.left - CARD_W - GAP
    } else if (place === 'top') {
      top = box.top - GAP - h
    } else {
      top = box.top + box.height + GAP
    }

    // If a bottom-placed card would overflow, flip it above the target
    if (place === 'bottom' && top + h + GAP > window.innerHeight) {
      const above = box.top - GAP - h
      if (above >= GAP) top = above
    }

    return {
      top: Math.max(GAP, Math.min(top, window.innerHeight - h - GAP)),
      left: Math.max(GAP, Math.min(left, window.innerWidth - CARD_W - GAP)),
      width: CARD_W,
    }
  }

  return (
    <div className="fixed inset-0 z-[100]" style={{ pointerEvents: 'none' }}>
      {/* Dim layer. Four panels around the target rather than one overlay with
          a hole, so the highlighted element stays visually crisp. */}
      {box ? (
        <>
          <div style={panel(0, 0, '100vw', box.top - PAD)} />
          <div style={panel(box.top - PAD, 0, box.left - PAD, box.height + PAD * 2)} />
          <div
            style={panel(
              box.top - PAD,
              box.left + box.width + PAD,
              `calc(100vw - ${box.left + box.width + PAD}px)`,
              box.height + PAD * 2
            )}
          />
          <div
            style={panel(
              box.top + box.height + PAD,
              0,
              '100vw',
              `calc(100vh - ${box.top + box.height + PAD}px)`
            )}
          />
          {/* Ring around the target */}
          <div
            data-testid="tour-ring"
            style={{
              position: 'fixed',
              top: box.top - PAD,
              left: box.left - PAD,
              width: box.width + PAD * 2,
              height: box.height + PAD * 2,
              border: '2px solid #1773eb',
              borderRadius: 8,
              boxShadow: '0 0 0 4px rgba(23,115,235,0.25)',
              pointerEvents: 'none',
            }}
          />
        </>
      ) : (
        <div style={panel(0, 0, '100vw', '100vh')} />
      )}

      {/* Card */}
      <div
        ref={cardRef}
        data-testid="tour-card"
        className="fixed bg-white rounded-xl shadow-2xl p-4"
        style={{ ...cardStyle(), pointerEvents: 'auto' }}
      >
        <button
          className="absolute top-3 right-3 text-gray-300 hover:text-gray-600 transition-colors"
          onClick={finish}
          title="Skip the tour"
        >
          <X size={14} />
        </button>

        <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">
          Step {i + 1} of {TOUR_STEPS.length}
        </p>
        <h3 className="text-sm font-bold text-gray-900 mb-1.5 pr-5">{step.title}</h3>
        <p className="text-xs text-gray-600 leading-relaxed mb-4">
          {step.body}
          {inMore && <span className="block mt-1 text-gray-400">(in More at this width)</span>}
        </p>

        <div className="flex items-center justify-between">
          {/* Progress dots double as direct navigation */}
          <div className="flex items-center gap-1">
            {TOUR_STEPS.map((_, n) => (
              <button
                key={n}
                aria-label={`Go to step ${n + 1}`}
                onClick={() => setI(n)}
                style={{
                  width: n === i ? 14 : 5,
                  height: 5,
                  borderRadius: 3,
                  backgroundColor: n === i ? '#1773eb' : '#d1d5db',
                  transition: 'all 120ms',
                }}
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {i > 0 && (
              <button
                className="flex items-center gap-1 px-2 py-1 text-xs text-gray-500 hover:text-gray-900 transition-colors"
                onClick={() => setI((n) => n - 1)}
              >
                <ArrowLeft size={11} /> Back
              </button>
            )}
            <button
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-white text-xs font-medium transition-opacity hover:opacity-90"
              style={{ backgroundColor: '#1773eb' }}
              onClick={() => (isLast ? finish() : setI((n) => n + 1))}
            >
              {isLast ? 'Get started' : 'Next'}
              {!isLast && <ArrowRight size={11} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function panel(
  top: number | string,
  left: number | string,
  width: number | string,
  height: number | string
): React.CSSProperties {
  return {
    position: 'fixed',
    top,
    left,
    width,
    height,
    backgroundColor: 'rgba(15,16,66,0.55)',
    pointerEvents: 'auto',
  }
}
