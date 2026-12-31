/**
 * Pins the focus rules: what is faded and counted, that a type arriving while
 * focused joins it, and how deleting and undoing focused types moves the count.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { leaveOut, join, viewFocus } from '../src/lib/focus'

const sorted = (s: Set<string>) => [...s].sort()

test('focusing on two of five leaves the other three out, faded', () => {
  const outside = leaveOut(['a', 'b', 'c', 'd', 'e'], ['b', 'd'])
  assert.deepEqual(sorted(outside), ['a', 'c', 'e'])
  const v = viewFocus(['a', 'b', 'c', 'd', 'e'], outside)
  assert.deepEqual(sorted(v.faded), ['a', 'c', 'e'])
  assert.equal(v.focused, 2)
  assert.equal(v.total, 5)
})

test('a type that arrives while focused joins the focus', () => {
  const outside = leaveOut(['a', 'b', 'c'], ['a'])
  const v = viewFocus(['a', 'b', 'c', 'new'], outside)
  assert.equal(v.faded.has('new'), false)
  assert.equal(v.focused, 2)
  assert.equal(v.total, 4)
})

test('joining takes types out of the faded set, and leaves the rest', () => {
  const outside = leaveOut(['a', 'b', 'c', 'd'], ['a'])
  const next = join(outside, ['c', 'a'])
  assert.deepEqual(sorted(next), ['b', 'd'])
  assert.equal(join(next, ['a']), next, 'joining only focused types changes nothing')
})

test('deleting a focused type lowers the count, and its undo brings it back focused', () => {
  const outside = leaveOut(['a', 'b', 'c'], ['a', 'b'])
  assert.equal(viewFocus(['a', 'c'], outside).focused, 1)
  const back = viewFocus(['a', 'b', 'c'], outside)
  assert.equal(back.focused, 2)
  assert.equal(back.faded.has('b'), false)
})

test('a faded type deleted and brought back by undo is still faded', () => {
  const outside = leaveOut(['a', 'b', 'c'], ['a'])
  assert.equal(viewFocus(['a', 'b'], outside).total, 2)
  assert.equal(viewFocus(['a', 'b', 'c'], outside).faded.has('c'), true)
})

test('with every focused type deleted, nothing is focused', () => {
  const outside = leaveOut(['a', 'b', 'c'], ['a'])
  const v = viewFocus(['b', 'c'], outside)
  assert.equal(v.focused, 0)
  assert.deepEqual(sorted(v.faded), ['b', 'c'])
})
