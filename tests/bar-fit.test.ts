/**
 * Pins fitBar, which decides what the main bar shows at a given width: the
 * order things give way in, that the core never leaves, and that the hidden
 * set only grows as the bar narrows, so a resize cannot make it flicker.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fitBar, DROP_ORDER, type BarWidths } from '../src/lib/bar-fit'

const widths = (available: number, over: Partial<BarWidths> = {}): BarWidths => ({
  available,
  gap: 12,
  core: [28, 9, 9, 258, 80, 140, 36],
  wordmark: 120,
  project: 200,
  projectMin: 120,
  items: { kinds: 90, import: 95, share: 100, arrange: 115 },
  more: 85,
  ...over,
})
// core 560 + project 200 + items 400 + wordmark 120 + 11 gaps of 12 = 1412
const FULL = 1412

test('everything fits when there is room', () => {
  assert.deepEqual(fitBar(widths(FULL)), { wordmark: true, projectMax: 200, hidden: [] })
})

test('the wordmark text goes first', () => {
  assert.deepEqual(fitBar(widths(FULL - 1)), { wordmark: false, projectMax: 200, hidden: [] })
})

test('then the project name shrinks, no further than its minimum', () => {
  const noWordmark = FULL - 120
  assert.deepEqual(fitBar(widths(noWordmark - 30)), { wordmark: false, projectMax: 170, hidden: [] })
  assert.deepEqual(fitBar(widths(noWordmark - 80)), { wordmark: false, projectMax: 120, hidden: [] })
})

test('then Kinds, Import, Share and Arrange move to More, in that order', () => {
  const shrunk = FULL - 120 - 80
  // Kinds out, More in: -90 +85, same number of gaps
  assert.deepEqual(fitBar(widths(shrunk - 1)).hidden, ['kinds'])
  assert.deepEqual(fitBar(widths(shrunk - 5 - 1)).hidden, ['kinds', 'import'])
  assert.deepEqual(fitBar(widths(0)).hidden, [...DROP_ORDER])
})

test('a shrunk project name takes back the room an item frees', () => {
  const fit = fitBar(widths(FULL - 120 - 80 - 1))
  assert.deepEqual(fit.hidden, ['kinds'])
  assert.equal(fit.projectMax, 124)
})

test('a short project name is never widened', () => {
  assert.equal(fitBar(widths(FULL - 120 - 60, { project: 60 })).projectMax, 60)
})

test('the hidden set only grows as the bar narrows', () => {
  let last: string[] = []
  for (let available = 1600; available >= 0; available -= 1) {
    const { hidden } = fitBar(widths(available))
    assert.ok(last.every((id) => hidden.includes(id as never)), `at ${available}`)
    assert.deepEqual(hidden, DROP_ORDER.slice(0, hidden.length), `prefix at ${available}`)
    last = hidden
  }
})
