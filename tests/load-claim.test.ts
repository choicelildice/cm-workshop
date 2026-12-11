/**
 * A board whose load lost something has saving paused. Switching projects
 * clears the pause for the incoming board; if that switch is cancelled before
 * its load resolves (another switch, or StrictMode's re-run), the claim goes
 * back to the previous board and must carry its pause with it, or the next
 * run flushes the lossy in-memory nodes over the stored copy.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { releaseClaim, type LoadClaim } from '../src/lib/load-claim'

const pausedA = { loadedProject: 'A', savePaused: true }
const claimedB = { loadedProject: 'B', savePaused: false }

test('a cancelled load gives back the previous project and its pause', () => {
  assert.deepEqual(releaseClaim(claimedB, 'B', false, pausedA), pausedA)
})

test('a cancelled load of an unpaused previous board stays unpaused', () => {
  const unpausedA = { loadedProject: 'A', savePaused: false }
  assert.deepEqual(releaseClaim(claimedB, 'B', false, unpausedA), unpausedA)
})

test('a load that resolved keeps its claim', () => {
  assert.deepEqual(releaseClaim(claimedB, 'B', true, pausedA), claimedB)
})

test('a claim that moved on to a third project is left alone', () => {
  const claimedC = { loadedProject: 'C', savePaused: false }
  assert.deepEqual(releaseClaim(claimedC, 'B', false, pausedA), claimedC)
})

test('two fast switches away from a paused board end with the pause intact', () => {
  // A is paused. Switch to B: claim B, pause cleared. Before B resolves,
  // switch to C: B's cleanup runs first and must hand A back, paused.
  let claim: LoadClaim = claimedB
  claim = releaseClaim(claim, 'B', false, pausedA)
  assert.deepEqual(claim, pausedA)
  // The run for C then sees previous = A with its pause, so it does not flush
  // A's in-memory nodes; it claims C and clears the pause for C's own load.
  const previousPaused = claim.savePaused
  assert.equal(previousPaused, true)
})
