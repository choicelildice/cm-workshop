/**
 * Pins the box-selection rule: any overlap, from the board's own geometry,
 * and never a node with no usable size.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nodesInBox } from '../src/lib/box-select'

const card = (id: string, x: number, y: number, width?: number, height?: number) => ({ id, x, y, width, height })

test('any overlap takes a card', () => {
  assert.deepEqual(nodesInBox([card('a', 0, 0, 200, 300)], { x: 190, y: 290, width: 50, height: 50 }), ['a'])
})

test('a box in empty space next to a card takes nothing', () => {
  assert.deepEqual(nodesInBox([card('a', 0, 0, 200, 300)], { x: 201, y: 0, width: 50, height: 50 }), [])
})

test('a node with no usable size is never taken, wherever it is', () => {
  const far = [card('noSize', 5000, 5000), card('zero', 10, 10, 0, 0), card('nan', NaN, 0, 100, 100)]
  assert.deepEqual(nodesInBox(far, { x: 0, y: 0, width: 200, height: 200 }), [])
})

test('a box dragged up and to the left selects the same as one dragged down and right', () => {
  const nodes = [card('a', 0, 0, 200, 300), card('b', 400, 0, 200, 300)]
  assert.deepEqual(nodesInBox(nodes, { x: 250, y: 50, width: -100, height: -40 }), nodesInBox(nodes, { x: 150, y: 10, width: 100, height: 40 }))
})
