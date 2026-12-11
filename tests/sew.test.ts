/**
 * Pins the sewing geometry: pieces scaled to the widest, stacked edge to edge,
 * each later piece able to overlap the one above within bounds, the whole
 * result scaled down together when it would exceed the canvas caps.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { layoutSewn, maxOverlap, MAX_SEWN_HEIGHT, MAX_SEWN_WIDTH } from '../src/lib/sew'

test('equal widths stack edge to edge', () => {
  const l = layoutSewn([{ width: 400, height: 300 }, { width: 400, height: 500 }])
  assert.deepEqual([l.width, l.height, l.scale], [400, 800, 1])
  assert.deepEqual(l.tops, [0, 300])
  assert.deepEqual(l.heights, [300, 500])
})

test('narrower pieces are scaled up to the widest, never the other way', () => {
  const l = layoutSewn([{ width: 200, height: 100 }, { width: 400, height: 100 }])
  assert.equal(l.width, 400)
  assert.deepEqual(l.heights, [200, 100])
  assert.deepEqual(l.tops, [0, 200])
})

test('an overlap pulls a piece up over the one above it', () => {
  const l = layoutSewn([{ width: 400, height: 300 }, { width: 400, height: 300 }], [0, 40])
  assert.deepEqual(l.tops, [0, 260])
  assert.equal(l.height, 560)
})

test('overlap is clamped to the shorter neighbour and never negative', () => {
  assert.equal(maxOverlap(300, 100), 100)
  assert.equal(maxOverlap(100, 300), 100)
  const tooMuch = layoutSewn([{ width: 400, height: 300 }, { width: 400, height: 100 }], [0, 999])
  assert.deepEqual(tooMuch.tops, [0, 200], 'cannot climb above the top of the shorter overlap')
  const negative = layoutSewn([{ width: 400, height: 300 }, { width: 400, height: 100 }], [0, -50])
  assert.deepEqual(negative.tops, [0, 300], 'a gap is not an option; pieces stay butted')
})

test('overlap given in common-width pixels survives the width scaling of a narrow piece', () => {
  // Piece 2 is half as wide, so it is drawn at twice its size; an overlap of
  // 50 is 50 result pixels regardless.
  const l = layoutSewn([{ width: 400, height: 400 }, { width: 200, height: 200 }], [0, 50])
  assert.deepEqual(l.heights, [400, 400])
  assert.deepEqual(l.tops, [0, 350])
})

test('a result taller than the cap scales everything down together', () => {
  const pieces = Array.from({ length: 10 }, () => ({ width: 1000, height: 1000 }))
  const l = layoutSewn(pieces)
  assert.equal(l.height, MAX_SEWN_HEIGHT)
  assert.equal(l.width, 800)
  assert.ok(l.scale < 1)
  assert.deepEqual(l.heights, Array(10).fill(800))
  assert.equal(l.tops[9], 7200)
})

test('a result wider than the cap scales down too', () => {
  const l = layoutSewn([{ width: 4000, height: 100 }])
  assert.equal(l.width, MAX_SEWN_WIDTH)
  assert.equal(l.height, 50)
})

test('no pieces is an empty layout', () => {
  assert.deepEqual(layoutSewn([]), { width: 0, height: 0, scale: 1, tops: [], heights: [] })
})

test('cap: false keeps the common-width geometry for a preview to scale from', () => {
  const pieces = Array.from({ length: 10 }, () => ({ width: 1000, height: 1000 }))
  const l = layoutSewn(pieces, [], false)
  assert.deepEqual([l.width, l.height, l.scale], [1000, 10000, 1])
  assert.equal(l.tops[9], 9000)
})
