/**
 * Pins the grip reorder arithmetic: the drop slot is the nearest one at any
 * drag speed, the lifted row stays inside the list, the other rows slide by
 * one row to open the gap, and a drop on the field's own slot is no move.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reorderTarget, liftedOffset, rowShift, reorderIndex } from '../src/lib/field-reorder'

const H = 26

test('the drop slot is the nearest one, past half a row', () => {
  assert.equal(reorderTarget(1, 0, H, 4), 1)
  assert.equal(reorderTarget(1, 12, H, 4), 1, 'under half a row stays put')
  assert.equal(reorderTarget(1, 14, H, 4), 2, 'past half a row takes the next slot')
  assert.equal(reorderTarget(1, -14, H, 4), 0)
  assert.equal(reorderTarget(0, 2.6 * H, H, 4), 3)
})

test('the drop slot stays inside the list', () => {
  assert.equal(reorderTarget(0, -500, H, 4), 0)
  assert.equal(reorderTarget(3, 500, H, 4), 3)
})

test('the lifted row follows the pointer but not past either end', () => {
  assert.equal(liftedOffset(1, 10, H, 4), 10)
  assert.equal(liftedOffset(1, -500, H, 4), -H)
  assert.equal(liftedOffset(1, 500, H, 4), 2 * H)
})

test('rows between the old and new slot slide one row to open the gap', () => {
  // Field 1 moved down to slot 3: rows 2 and 3 move up, row 0 stays
  assert.deepEqual([0, 2, 3].map((i) => rowShift(i, 1, 3, H)), [0, -H, -H])
  // Field 3 moved up to slot 1: rows 1 and 2 move down, row 0 stays
  assert.deepEqual([0, 1, 2].map((i) => rowShift(i, 3, 1, H)), [0, H, H])
  // No move, no slide
  assert.deepEqual([0, 2, 3].map((i) => rowShift(i, 1, 1, H)), [0, 0, 0])
})

test('the reorder index matches Canvas: a move down counts the slot below', () => {
  assert.equal(reorderIndex(1, 1), null, 'a drop on its own slot is no move')
  assert.equal(reorderIndex(1, 2), 3)
  assert.equal(reorderIndex(2, 1), 1)
  assert.equal(reorderIndex(0, 3), 4)
})

test('the reorder index lands the field where it was dropped', () => {
  // The same splice Canvas's handleReorderField performs
  const move = (list: string[], from: number, to: number) => {
    const toIndex = reorderIndex(from, to)
    if (toIndex === null) return list
    const next = [...list]
    const [moved] = next.splice(from, 1)
    next.splice(from < toIndex ? toIndex - 1 : toIndex, 0, moved)
    return next
  }
  const list = ['a', 'b', 'c', 'd']
  assert.deepEqual(move(list, 1, 2), ['a', 'c', 'b', 'd'])
  assert.deepEqual(move(list, 2, 1), ['a', 'c', 'b', 'd'])
  assert.deepEqual(move(list, 0, 3), ['b', 'c', 'd', 'a'])
  assert.deepEqual(move(list, 3, 0), ['d', 'a', 'b', 'c'])
  assert.deepEqual(move(list, 2, 2), list)
})
