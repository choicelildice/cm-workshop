/**
 * Pins the box-selection rule that replaces React Flow's touch-anything test:
 * header or 20% of the area, and never a node with no usable size.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nodesInBox } from '../src/lib/box-select'

const card = (id: string, x: number, y: number, width?: number, height?: number) => ({ id, x, y, width, height })

test('a box over a card header takes it', () => {
  assert.deepEqual(nodesInBox([card('a', 0, 0, 200, 300)], { x: 150, y: 10, width: 100, height: 10 }), ['a'])
})

test('a hidden sliver at the bottom of a tall card does not count', () => {
  // The tall card ends 30px into the row below; the box sits in that row
  const tall = card('tall', 0, 0, 200, 730)
  const below = card('below', 0, 700, 200, 120)
  assert.deepEqual(nodesInBox([tall, below], { x: 10, y: 690, width: 180, height: 60 }), ['below'])
})

test('covering a fifth of a card without its header counts', () => {
  assert.deepEqual(nodesInBox([card('a', 0, 0, 100, 500)], { x: 0, y: 100, width: 100, height: 100 }), ['a'])
  assert.deepEqual(nodesInBox([card('a', 0, 0, 100, 500)], { x: 0, y: 100, width: 100, height: 99 }), [])
})

test('a node with no usable size is never taken, wherever it is', () => {
  const far = [card('noSize', 5000, 5000), card('zero', 10, 10, 0, 0), card('nan', NaN, 0, 100, 100)]
  assert.deepEqual(nodesInBox(far, { x: 0, y: 0, width: 200, height: 200 }), [])
})

test('a box dragged up and to the left selects the same as one dragged down and right', () => {
  const nodes = [card('a', 0, 0, 200, 300), card('b', 400, 0, 200, 300)]
  assert.deepEqual(nodesInBox(nodes, { x: 250, y: 50, width: -100, height: -40 }), nodesInBox(nodes, { x: 150, y: 10, width: 100, height: 40 }))
})
