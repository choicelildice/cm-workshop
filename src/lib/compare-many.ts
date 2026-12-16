/**
 * Structural comparison across two or more content types, as a matrix: one
 * row per field, one column per type, a mark where the type has the field.
 *
 * Fields are grouped, at most one field per type in a group. Exact matches on
 * the normalised name form the first groups; then the closest two groups that
 * share no type are merged while their names are similar enough (see
 * compare-types for the similarity and its threshold).
 *
 * Rows come back in three bands, which is how the matrix is read: fields every
 * type has, fields some types share, fields only one type has. A column whose
 * every field appears in another column is called out: that is the
 * "do we need both of these?" signal.
 */
import type { ContentField } from './types'
import { normalize, similarity, FUZZY_THRESHOLD } from './compare-types'
import { FIELD_TYPE_META } from './field-type-meta'

/**
 * Above this many fields across the selected types the matrix is refused: the
 * merge loop is quadratic in groups per merge, so a board-wide selection with
 * many similar names could hang the tab. Measured on fuzzy-heavy fields: 600
 * took 0.7 s, 1000 took 4 s, 2000 took 20 to 34 s; 500 keeps it under half a
 * second. A typical workshop comparison is well under 100.
 */
export const MAX_COMPARE_FIELDS = 500

/** The matrix, or how many fields made it too large to compute. */
export function compareManyOrRefuse(columns: TypeColumn[]): ManyComparison | { tooLarge: number } {
  const fieldCount = columns.reduce((n, c) => n + c.fields.length, 0)
  return fieldCount > MAX_COMPARE_FIELDS ? { tooLarge: fieldCount } : compareManyTypes(columns)
}

/**
 * The compared ids with `adding` appended on the right, in order, skipping any
 * already compared; or, when that would take the columns still on the board
 * past MAX_COMPARE_FIELDS, the field count it would reach. `ids` may name a
 * deleted card, which keeps its place so undoing the delete brings it back.
 */
export function extendComparison(
  ids: string[],
  columns: TypeColumn[],
  adding: TypeColumn[]
): { ids: string[] } | { tooLarge: number } {
  const fresh = adding.filter((c, i) => !ids.includes(c.id) && adding.findIndex((d) => d.id === c.id) === i)
  const fieldCount = [...columns, ...fresh].reduce((n, c) => n + c.fields.length, 0)
  if (fresh.length && fieldCount > MAX_COMPARE_FIELDS) return { tooLarge: fieldCount }
  return { ids: [...ids, ...fresh.map((c) => c.id)] }
}

export interface TypeColumn {
  id: string
  label: string
  fields: ContentField[]
}

/** One way the members of a row disagree, worded for the row and for its tooltip. */
export interface RowDifference {
  kind: 'type' | 'list' | 'localized' | 'required'
  /** Short enough for the row: "Text / Reference", "required in Hero only". */
  short: string
  /** Spelled out per type: "Text in Hero and Credit, Reference in Byline". */
  long: string
}

export interface FieldGroup {
  /** The name shown for the row: the most common among members, first wins ties. */
  name: string
  /** Type id to that type's field; at most one per type. */
  members: Record<string, ContentField>
  /** True when at least one member joined by fuzzy name match rather than exact. */
  fuzzy: boolean
  /** True when members disagree on type, list, localization or required. */
  differs: boolean
  differences: RowDifference[]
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

/** Every field across every column, indexed once; groups hold indices into this. */
interface Entry {
  typeId: string
  field: ContentField
  norm: string
  /** Column index * 1000 + position in the column: 1000 is simply more fields than a type will have. */
  order: number
}

interface Group {
  /** Indices into the entry list, at most one per type. */
  idx: number[]
  types: Set<string>
  fuzzy: boolean
}

function groupName(g: Group, entries: Entry[]): string {
  const counts = new Map<string, number>()
  const names = g.idx.map((i) => entries[i].field.name)
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1)
  let best = names[0]
  for (const n of names) if ((counts.get(n) ?? 0) > (counts.get(best) ?? 0)) best = n
  return best
}

/** "Hero", "Hero and Credit", "Hero, Byline and Credit". */
function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/**
 * How the same field differs between types, if it does, worded for a row and
 * for its tooltip. The field type is compared by its Contentful label per
 * type (ids with one label cannot occur: migrateFieldType rewrites legacy ids
 * on load, before any field reaches this); each flag is named with the types
 * that set it ("required in Hero only"), since a flag set on one side and not
 * the other is the usual case and reads better than true/false per column.
 */
export function describeDifferences(members: { type: string; field: ContentField }[]): RowDifference[] {
  if (members.length < 2) return []
  const out: RowDifference[] = []

  const typeLabels = members.map((m) => FIELD_TYPE_META[m.field.type]?.label ?? m.field.type)
  if (new Set(typeLabels).size > 1) {
    const byLabel = new Map<string, string[]>()
    members.forEach((m, i) => byLabel.set(typeLabels[i], [...(byLabel.get(typeLabels[i]) ?? []), m.type]))
    out.push({
      kind: 'type',
      short: [...byLabel.keys()].join(' / '),
      long: [...byLabel.entries()].map(([label, types]) => `${label} in ${listNames(types)}`).join(', '),
    })
  }

  const flag = (kind: RowDifference['kind'], word: string, has: (f: ContentField) => boolean) => {
    const withIt = members.filter((m) => has(m.field)).map((m) => m.type)
    if (withIt.length === 0 || withIt.length === members.length) return
    const where = `${word} in ${listNames(withIt)}${withIt.length === 1 ? ' only' : ''}`
    out.push({ kind, short: where, long: where })
  }
  flag('list', 'a list', (f) => !!f.isArray)
  flag('localized', 'localized', (f) => !!f.localized)
  flag('required', 'required', (f) => !!f.required)
  return out
}

/** Room in a row for the detail itself; beyond this only the kind is shown and the tooltip has the rest. */
export const INLINE_DETAIL_MAX = 28

/** What follows "differs:" in a row: the detail when it fits, else the kinds. */
export function differsInline(differences: RowDifference[]): string {
  const detail = differences.map((d) => d.short).join(', ')
  if (detail.length <= INLINE_DETAIL_MAX) return detail
  const kinds = differences.map((d) => (d.kind === 'type' ? 'type' : 'flags'))
  return [...new Set(kinds)].join(', ')
}

/** The tooltip for a differing row: every difference spelled out per type. */
export function differsTitle(differences: RowDifference[]): string {
  return differences.map((d) => d.long).join('; ')
}

function groupDifferences(g: Group, entries: Entry[], labelOf: (typeId: string) => string): RowDifference[] {
  return describeDifferences(g.idx.map((i) => ({ type: labelOf(entries[i].typeId), field: entries[i].field })))
}

export function compareManyTypes(columns: TypeColumn[]): ManyComparison {
  const entries: Entry[] = []
  columns.forEach((col, ci) =>
    col.fields.forEach((f, fi) => entries.push({ typeId: col.id, field: f, norm: normalize(f.name), order: ci * 1000 + fi }))
  )
  const n = entries.length

  // Name similarity for every pair of fields, computed once: the merge loop
  // below asks for it repeatedly, and an edit distance per ask made the matrix
  // cost millions of comparisons per render on a real board.
  const sim = new Float32Array(n * n)
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const s = entries[i].norm === entries[j].norm ? 1 : similarity(entries[i].norm, entries[j].norm)
      sim[i * n + j] = s
      sim[j * n + i] = s
    }
  }
  /** The closest two groups could be, by name: the best similarity across their members. */
  const groupSimilarity = (a: Group, b: Group) => {
    let best = 0
    for (const i of a.idx) for (const j of b.idx) if (sim[i * n + j] > best) best = sim[i * n + j]
    return best
  }

  // Pass 1: one group per distinct normalised name, at most one field per type
  const byName = new Map<string, Group>()
  const groups: Group[] = []
  entries.forEach((e, i) => {
    let g = byName.get(e.norm)
    if (g && g.types.has(e.typeId)) g = undefined // a second same-named field in one type starts its own
    if (!g) {
      g = { idx: [], types: new Set(), fuzzy: false }
      groups.push(g)
      if (!byName.has(e.norm)) byName.set(e.norm, g)
    }
    g.idx.push(i)
    g.types.add(e.typeId)
  })

  // Pass 2: merge the globally closest pair of groups that share no type,
  // while similar enough, so the best match claims first rather than
  // iteration order deciding.
  for (;;) {
    let best: { a: number; b: number; score: number } | null = null
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const a = groups[i], b = groups[j]
        let disjoint = true
        for (const t of a.types) if (b.types.has(t)) { disjoint = false; break }
        if (!disjoint) continue
        const score = groupSimilarity(a, b)
        if (score >= FUZZY_THRESHOLD && (!best || score > best.score)) best = { a: i, b: j, score }
      }
    }
    if (!best) break
    const a = groups[best.a], b = groups[best.b]
    groups.splice(best.b, 1)
    a.idx.push(...b.idx)
    for (const t of b.types) a.types.add(t)
    a.fuzzy = true
  }

  const firstOrder = (g: Group) => Math.min(...g.idx.map((i) => entries[i].order))
  const labelOf = (typeId: string) => columns.find((c) => c.id === typeId)?.label ?? typeId
  const toRow = (g: Group): FieldGroup => {
    const differences = groupDifferences(g, entries, labelOf)
    return {
      name: groupName(g, entries),
      members: Object.fromEntries(g.idx.map((i) => [entries[i].typeId, entries[i].field])),
      fuzzy: g.fuzzy,
      differs: differences.length > 0,
      differences,
    }
  }
  const size = (g: Group) => g.idx.length
  const sorted = [...groups].sort((x, y) => size(y) - size(x) || firstOrder(x) - firstOrder(y))

  const inAll = sorted.filter((g) => size(g) === columns.length).map(toRow)
  const inSome = sorted.filter((g) => size(g) > 1 && size(g) < columns.length).map(toRow)
  const inOne = sorted.filter((g) => size(g) === 1).map(toRow)

  // A column every field of which is matched in another column. Two columns
  // that cover each other have the same fields; those are reported together
  // as identical rather than as a pair of subsets each way.
  const covers = (a: TypeColumn, b: TypeColumn) =>
    a.fields.length > 0 && groups.filter((g) => g.types.has(a.id)).every((g) => g.types.has(b.id))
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
