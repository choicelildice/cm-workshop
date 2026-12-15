/**
 * Field-name matching for the comparison matrix (compare-many): two names are
 * the same field when they normalise to the same string, and a fuzzy match
 * when their similarity reaches FUZZY_THRESHOLD, so `author`, `authorRef` and
 * `Author_Ref` line up in a model review.
 */

/** Lowercase, alphanumeric-only, so `Author`, `author_ref`, and `AuthorRef` compare fairly. */
export function normalize(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/**
 * Levenshtein edit distance, iterative with a rolling two-row buffer rather
 * than a full matrix, since field name comparisons run in a tight loop (every
 * unmatched field on one side against every unmatched field on the other).
 */
function editDistance(a: string, b: string): number {
  if (a === b) return 0
  if (a.length === 0) return b.length
  if (b.length === 0) return a.length

  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  let curr = new Array<number>(b.length + 1)

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i
    for (let j = 1; j <= b.length; j++) {
      curr[j] =
        a[i - 1] === b[j - 1]
          ? prev[j - 1]
          : 1 + Math.min(prev[j - 1], prev[j], curr[j - 1])
    }
    ;[prev, curr] = [curr, prev]
  }
  return prev[b.length]
}

/**
 * Similarity in [0, 1], 1 meaning identical. Normalised by the longer string's
 * length so short names aren't unfairly punished by a fixed edit-count
 * threshold (a 2-edit difference matters more on "id" than on "publishedAt").
 */
export function similarity(a: string, b: string): number {
  const longer = Math.max(a.length, b.length)
  if (longer === 0) return 1
  return 1 - editDistance(a, b) / longer
}

/** Below this, two field names are treated as unrelated rather than a fuzzy match. */
export const FUZZY_THRESHOLD = 0.6
