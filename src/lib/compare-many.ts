/**
 * Structural comparison across three or more content types, as a matrix: one
 * row per field, one column per type, a mark where the type has the field.
 *
 * The two-type comparison (compare-types) pairs fields; this groups them. A
 * group holds at most one field per type. Exact matches on the normalised name
 * form the first groups; then the closest two groups that share no type are
 * merged while their names are similar enough, the same threshold and
 * similarity the pair view uses, so a field the pair view would match the
 * matrix matches too.
 *
 * Rows come back in three bands, which is how the matrix is read: fields every
 * type has, fields some types share, fields only one type has. A column whose
 * every field appears in another column is called out: that is the
 * "do we need both of these?" signal, as it is for the pair view.
 */
import type { ContentField } from './types'
import { normalize, similarity, fieldDiffers, FUZZY_THRESHOLD } from './compare-types'

export interface TypeColumn {
  id: string
  label: string
  fields: ContentField[]
}

export interface FieldGroup {
  /** The name shown for the row: the most common among members, first wins ties. */
  name: string
  /** Type id to that type's field; at most one per type. */
  members: Record<string, ContentField>
  /** True when at least one member joined by fuzzy name match rather than exact. */
  fuzzy: boolean
  /** True when members disagree on type, list or localization. */
  differs: boolean
}

export interface ManyComparison {
  columns: TypeColumn[]
  inAll: FieldGroup[]
  inSome: FieldGroup[]
  inOne: FieldGroup[]
  /** `of`'s fields all appear in `within`, and not the other way round; type ids. */
  subsets: { of: string; within: string }[]
  /** Types whose fields all match each other, as groups of type ids; the strongest "do we need both?" signal. */
  identical: string[][]
}

interface Group {
  members: Record<string, ContentField>
  names: string[]
  fuzzy: boolean
}

function groupName(g: Group): string {
  const counts = new Map<string, number>()
  for (const n of g.names) counts.set(n, (counts.get(n) ?? 0) + 1)
  let best = g.names[0]
  for (const n of g.names) if ((counts.get(n) ?? 0) > (counts.get(best) ?? 0)) best = n
  return best
}

/** The closest two groups could be, by name: the best similarity across their members' names. */
function groupSimilarity(a: Group, b: Group): number {
  let best = 0
  for (const x of a.names) for (const y of b.names) best = Math.max(best, similarity(normalize(x), normalize(y)))
  return best
}

function groupDiffers(g: Group): boolean {
  const fields = Object.values(g.members)
  return fields.some((f) => fieldDiffers(fields[0], f) !== null)
}

export function compareManyTypes(columns: TypeColumn[]): ManyComparison {
  // Pass 1: one group per distinct normalised name, at most one field per type
  const byName = new Map<string, Group>()
  const groups: Group[] = []
  for (const col of columns) {
    for (const f of col.fields) {
      const key = normalize(f.name)
      let g = byName.get(key)
      if (g && col.id in g.members) g = undefined // a second same-named field in one type starts its own
      if (!g) {
        g = { members: {}, names: [], fuzzy: false }
        groups.push(g)
        if (!byName.has(key)) byName.set(key, g)
      }
      g.members[col.id] = f
      g.names.push(f.name)
    }
  }

  // Pass 2: merge the globally closest disjoint pair while similar enough,
  // so the best match claims first rather than iteration order deciding.
  for (;;) {
    let best: { a: number; b: number; score: number } | null = null
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const a = groups[i], b = groups[j]
        if (Object.keys(a.members).some((t) => t in b.members)) continue
        const score = groupSimilarity(a, b)
        if (score >= FUZZY_THRESHOLD && (!best || score > best.score)) best = { a: i, b: j, score }
      }
    }
    if (!best) break
    const a = groups[best.a], b = groups[best.b]
    groups.splice(best.b, 1)
    a.members = { ...a.members, ...b.members }
    a.names = [...a.names, ...b.names]
    a.fuzzy = true
  }

  const order = new Map<string, number>()
  columns.forEach((col, ci) => col.fields.forEach((f, fi) => order.set(f.id, ci * 1000 + fi)))
  const firstOrder = (g: Group) => Math.min(...Object.values(g.members).map((f) => order.get(f.id) ?? 0))

  const toRow = (g: Group): FieldGroup => ({ name: groupName(g), members: g.members, fuzzy: g.fuzzy, differs: groupDiffers(g) })
  const size = (g: Group) => Object.keys(g.members).length
  const sorted = [...groups].sort((x, y) => size(y) - size(x) || firstOrder(x) - firstOrder(y))

  const inAll = sorted.filter((g) => size(g) === columns.length && columns.length > 1).map(toRow)
  const inSome = sorted.filter((g) => size(g) > 1 && size(g) < columns.length).map(toRow)
  const inOne = sorted.filter((g) => size(g) === 1).map(toRow)

  // A column every field of which is matched in another column. Two columns
  // that cover each other have the same fields; those are reported together
  // as identical rather than as a pair of subsets each way.
  const covers = (a: TypeColumn, b: TypeColumn) =>
    a.fields.length > 0 && groups.filter((g) => a.id in g.members).every((g) => b.id in g.members)
  const identical: string[][] = []
  const placed = new Set<string>()
  for (const a of columns) {
    if (placed.has(a.id)) continue
    const same = columns.filter((b) => b.id !== a.id && covers(a, b) && covers(b, a)).map((b) => b.id)
    if (same.length) {
      identical.push([a.id, ...same])
      for (const id of [a.id, ...same]) placed.add(id)
    }
  }
  const subsets: ManyComparison['subsets'] = []
  for (const a of columns) {
    for (const b of columns) {
      if (a.id !== b.id && covers(a, b) && !covers(b, a)) subsets.push({ of: a.id, within: b.id })
    }
  }

  return { columns, inAll, inSome, inOne, subsets, identical }
}
