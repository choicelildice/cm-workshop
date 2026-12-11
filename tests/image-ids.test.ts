/**
 * Pins allImageNodeIds, the cross-project half of image-blob cleanup: every
 * image node in every stored board, and every original piece a sewn image
 * records so it can be unsewn. A miss here deletes a picture another board
 * still shows, or the originals a sewn image needs to come apart again.
 */
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { allImageNodeIds } from '../src/lib/projects'

// A Storage look-alike: items are own enumerable properties, as in browsers,
// since allBoardIds enumerates them with Object.keys.
function fakeStorage() {
  const store: Record<string, string> = {}
  for (const [name, fn] of Object.entries({
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => { store[k] = String(v) },
    removeItem: (k: string) => { delete store[k] },
    clear: () => { for (const k of Object.keys(store)) delete store[k] },
  })) Object.defineProperty(store, name, { value: fn, enumerable: false })
  return store
}

beforeEach(() => {
  const ls = fakeStorage()
  ;(globalThis as unknown as { localStorage: unknown }).localStorage = ls
  ;(globalThis as unknown as { window: unknown }).window = { localStorage: ls }
})

const board = (nodes: unknown[]) => JSON.stringify({ nodes, edges: [] })
const image = (id: string, pieces?: { id: string }[]) => ({ id, type: 'image', position: { x: 0, y: 0 }, data: { label: id, ...(pieces ? { pieces } : {}) } })

test('collects image ids from every stored board, listed or not', () => {
  localStorage.setItem('cm-workshop-project-a', board([image('a1'), { id: 'c', type: 'contentType', position: { x: 0, y: 0 }, data: { label: 'T', fields: [] } }]))
  localStorage.setItem('cm-workshop-project-b', board([image('b1')]))
  localStorage.setItem('cm-workshop-projects', JSON.stringify([{ id: 'a', name: 'A', updatedAt: 1 }])) // b is unlisted
  assert.deepEqual([...allImageNodeIds()].sort(), ['a1', 'b1'])
})

test('a sewn image keeps its recorded pieces referenced', () => {
  localStorage.setItem('cm-workshop-project-a', board([image('sewn', [{ id: 'p1' }, { id: 'p2' }])]))
  assert.deepEqual([...allImageNodeIds()].sort(), ['p1', 'p2', 'sewn'])
})

test('images saved before sewing existed have no pieces and still count', () => {
  localStorage.setItem('cm-workshop-project-a', board([image('old')]))
  assert.deepEqual([...allImageNodeIds()], ['old'])
})

test('malformed pieces are ignored, never thrown on', () => {
  localStorage.setItem('cm-workshop-project-a', JSON.stringify({ nodes: [{ id: 's', type: 'image', position: { x: 0, y: 0 }, data: { label: 's', pieces: [null, {}, { id: 'ok' }] } }], edges: [] }))
  assert.deepEqual([...allImageNodeIds()].sort(), ['ok', 's'])
})
