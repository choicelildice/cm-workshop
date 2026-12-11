/**
 * Which board the in-memory nodes belong to, and whether saving it is paused
 * because it did not load intact. Canvas keeps both in refs; this is the one
 * rule about them that has a timing window worth pinning down.
 */
export interface LoadClaim {
  loadedProject: string | null
  savePaused: boolean
}

/**
 * The claim after a load for `projectId` ends before it resolved: the effect
 * was cleaned up by a further project switch, or by React StrictMode's
 * dev-only re-run.
 *
 * Starting a load claims the project and clears the pause, because the pause
 * belongs to the board that is about to be replaced. If that load never
 * finishes, the in-memory nodes are still the previous board's, so the claim
 * goes back to the previous project AND its pause comes back with it. Without
 * the pause, the next run would flush those nodes, which may be the lossy
 * load the pause exists to keep out of storage, over the previous board.
 *
 * A load that did resolve, or a claim that has since moved on to another
 * project, is left alone.
 */
export function releaseClaim(
  claim: LoadClaim,
  projectId: string,
  restored: boolean,
  before: LoadClaim
): LoadClaim {
  if (restored || claim.loadedProject !== projectId) return claim
  return before
}
