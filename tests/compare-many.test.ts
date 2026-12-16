/**
 * Pins the comparison matrix: fields grouped across two or more columns with
 * at most one per type, exact then fuzzy name matching, rows banded by how
 * many types share them, and a column whose fields all appear elsewhere
 * called out as a subset.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compareManyTypes, compareManyOrRefuse, extendComparison, MAX_COMPARE_FIELDS, describeDifferences, differsInline, differsTitle } from '../src/lib/compare-many'
import type { ContentField } from '../src/lib/types'

let n = 0
const f = (name: string, type: ContentField['type'] = 'text', extra: Partial<ContentField> = {}): ContentField =>
  ({ id: `f${++n}`, name, type, required: false, isArray: false, ...extra })
const col = (id: string, fields: ContentField[]) => ({ id, label: id, fields })

const hero = col('Hero', [f('Internal Name'), f('Title'), f('Description', 'richText'), f('Content', 'reference'), f('Hero Image', 'media'), f('CTA')])
const landing = col('Landing Page', [f('Internal Name'), f('Title'), f('Slug'), f('Hero Banner', 'reference')])
const advert = col('Advertisement', [f('Internal Name'), f('Title'), f('Description', 'richText'), f('Content', 'reference')])

test('rows are banded by how many types share the field', () => {
  const r = compareManyTypes([hero, landing, advert])
  assert.deepEqual(r.inAll.map((g) => g.name), ['Internal Name', 'Title'])
  assert.deepEqual(r.inSome.map((g) => g.name), ['Description', 'Content'])
  assert.deepEqual(r.inOne.map((g) => g.name).sort(), ['CTA', 'Hero Banner', 'Hero Image', 'Slug'])
})

test('a column whose fields all appear in another is a subset of it, and only it', () => {
  const r = compareManyTypes([hero, landing, advert])
  assert.deepEqual(r.subsets, [{ of: 'Advertisement', within: 'Hero' }])
  assert.deepEqual(r.identical, [])
})

test('types with the same fields are reported together, not as subsets each way', () => {
  const twin = col('Twin', [f('Internal Name'), f('Title'), f('Description', 'richText'), f('Content', 'reference')])
  const r = compareManyTypes([hero, advert, twin])
  assert.deepEqual(r.identical, [['Advertisement', 'Twin']])
  assert.deepEqual(r.subsets.sort((a, b) => a.of.localeCompare(b.of)), [
    { of: 'Advertisement', within: 'Hero' },
    { of: 'Twin', within: 'Hero' },
  ])
})

test('each group holds at most one field per type', () => {
  const r = compareManyTypes([hero, landing, advert])
  for (const g of [...r.inAll, ...r.inSome, ...r.inOne]) {
    assert.equal(Object.keys(g.members).length, new Set(Object.keys(g.members)).size)
  }
})

test('fuzzy names group, and are marked', () => {
  const r = compareManyTypes([col('A', [f('author')]), col('B', [f('authorRef')]), col('C', [f('Author_Ref', 'reference')])])
  assert.equal(r.inAll.length, 1)
  assert.equal(r.inAll[0].fuzzy, true)
  assert.equal(r.inAll[0].differs, true, 'C has a reference where A and B have text')
})

test('unrelated names stay apart', () => {
  const r = compareManyTypes([col('A', [f('title')]), col('B', [f('price')]), col('C', [f('publishedAt')])])
  assert.equal(r.inAll.length, 0)
  assert.equal(r.inOne.length, 3)
})

test('two same-named fields in one type do not collapse into one row', () => {
  const r = compareManyTypes([col('A', [f('title'), f('Title')]), col('B', [f('title')])])
  const rows = [...r.inAll, ...r.inSome, ...r.inOne]
  assert.equal(rows.length, 2)
  assert.equal(rows.filter((g) => 'A' in g.members && 'B' in g.members).length, 1)
})

test('an exact match across all claims before a fuzzy one elsewhere', () => {
  // "Content" is in all three exactly; "Contents" in D must not steal it
  const r = compareManyTypes([col('A', [f('Content')]), col('B', [f('Content')]), col('C', [f('Content')]), col('D', [f('Contents')])])
  assert.equal(r.inAll.length, 1)
  assert.deepEqual(Object.keys(r.inAll[0].members).sort(), ['A', 'B', 'C', 'D'])
  assert.equal(r.inAll[0].name, 'Content')
})

test('an empty column is never a subset, and does not break the bands', () => {
  const r = compareManyTypes([hero, col('Empty', []), advert])
  assert.equal(r.inAll.length, 0, 'nothing is in all three when one has nothing')
  assert.ok(r.subsets.every((s) => s.of !== 'Empty'))
})

test('a fuzzy merge is blocked when the groups share a type', () => {
  // A has both spellings; B's author_ref may join A's authorRef (exact after
  // normalising) but can never also absorb A's author, which shares type A.
  const r = compareManyTypes([col('A', [f('author'), f('authorRef')]), col('B', [f('author_ref', 'reference')]), col('C', [f('bio')])])
  const rows = [...r.inAll, ...r.inSome, ...r.inOne]
  const joined = rows.find((g) => 'B' in g.members)!
  assert.equal(joined.members.A.name, 'authorRef')
  assert.ok(rows.some((g) => Object.keys(g.members).length === 1 && g.members.A?.name === 'author'), 'author stays its own row')
})

test('a type disagreement is worded per type, short and long', () => {
  const r = compareManyTypes([col('Author Box', [f('author')]), col('Byline', [f('authorRef', 'reference')]), col('Credit', [f('Author_Ref')])])
  const d = r.inAll[0].differences
  assert.equal(d.length, 1)
  assert.equal(d[0].kind, 'type')
  assert.equal(d[0].short, 'Text / Reference')
  assert.equal(d[0].long, 'Text in Author Box and Credit, Reference in Byline')
})

test('a flag set on one side is worded as "in X only"; several differences list in order', () => {
  const r = compareManyTypes([
    col('Hero', [f('title', 'text', { required: true, localized: true })]),
    col('Landing Page', [f('title', 'text', { isArray: true })]),
    col('Advertisement', [f('title', 'text', { localized: true })]),
  ])
  const d = r.inAll[0].differences
  assert.deepEqual(d.map((x) => x.kind), ['list', 'localized', 'required'])
  assert.equal(d[0].short, 'a list in Landing Page only')
  assert.equal(d[1].short, 'localized in Hero and Advertisement')
  assert.equal(d[2].short, 'required in Hero only')
})

test('members that agree on everything have no differences', () => {
  const r = compareManyTypes([col('A', [f('title', 'text', { required: true })]), col('B', [f('Title', 'text', { required: true })]), col('C', [f('title', 'text', { required: true })])])
  assert.equal(r.inAll[0].differs, false)
  assert.deepEqual(r.inAll[0].differences, [])
})

test('two types: shared fields are in all, the rest in one only, none in some', () => {
  const r = compareManyTypes([hero, landing])
  assert.deepEqual(r.inAll.map((g) => g.name), ['Internal Name', 'Title'])
  assert.deepEqual(r.inSome, [])
  assert.deepEqual(r.inOne.map((g) => g.name).sort(), ['CTA', 'Content', 'Description', 'Hero Banner', 'Hero Image', 'Slug'])
})

test('two types: a fuzzy pair groups, and a required-only difference is worded per type', () => {
  const r = compareManyTypes([
    col('Hero', [f('title', 'text', { required: true }), f('author')]),
    col('Landing Page', [f('Title'), f('authorRef', 'reference')]),
  ])
  assert.equal(r.inAll.length, 2)
  const title = r.inAll.find((g) => g.name === 'title')!
  assert.equal(differsInline(title.differences), 'required in Hero only')
  assert.equal(differsTitle(title.differences), 'required in Hero only')
  const author = r.inAll.find((g) => g.members.Hero.name === 'author')!
  assert.equal(author.fuzzy, true)
  assert.equal(differsInline(author.differences), 'Text / Reference')
})

test('two types: one inside the other is a subset; the same fields are identical', () => {
  assert.deepEqual(compareManyTypes([hero, advert]).subsets, [{ of: 'Advertisement', within: 'Hero' }])
  const twin = col('Twin', advert.fields.map((x) => ({ ...x, id: x.id + 't' })))
  const r = compareManyTypes([advert, twin])
  assert.deepEqual(r.identical, [['Advertisement', 'Twin']])
  assert.deepEqual(r.subsets, [])
})

test('inline detail falls back to the kinds when it would not fit', () => {
  const d = describeDifferences([
    { type: 'Hero', field: f('title', 'text', { required: true }) },
    { type: 'Landing Page', field: f('title', 'reference', { isArray: true }) },
  ])
  assert.equal(differsInline(d), 'type, flags')
  assert.equal(differsTitle(d), 'Text in Hero, Reference in Landing Page; a list in Landing Page only; required in Hero only')
})

test('the matrix is computed at the field limit and refused one above it', () => {
  // Same name everywhere, so pass 1 collapses it and the test stays fast
  const cols = (total: number) => {
    const per = total / 5
    return Array.from({ length: 5 }, (_, t) => col(`T${t}`, Array.from({ length: per }, (_, i) => f(`field${i}`))))
  }
  const atLimit = compareManyOrRefuse(cols(MAX_COMPARE_FIELDS))
  assert.ok(!('tooLarge' in atLimit))
  const over = compareManyOrRefuse([...cols(MAX_COMPARE_FIELDS), col('Extra', [f('one more')])])
  assert.deepEqual(over, { tooLarge: MAX_COMPARE_FIELDS + 1 })
})

test('extendComparison appends new columns on the right, in order', () => {
  const a = col('a', [f('Title')]), b = col('b', [f('Title')]), c = col('c', [f('Body')]), d = col('d', [f('Slug')])
  assert.deepEqual(extendComparison(['a', 'b'], [a, b], [c]), { ids: ['a', 'b', 'c'] })
  assert.deepEqual(extendComparison(['a', 'b'], [a, b], [d, c]), { ids: ['a', 'b', 'd', 'c'] })
})

test('extendComparison skips types already compared, and duplicates in what is added', () => {
  const a = col('a', [f('Title')]), b = col('b', [f('Title')]), c = col('c', [f('Body')])
  assert.deepEqual(extendComparison(['a', 'b'], [a, b], [b, c, c]), { ids: ['a', 'b', 'c'] })
  assert.deepEqual(extendComparison(['a', 'b'], [a, b], [a]), { ids: ['a', 'b'] })
})

test('extendComparison keeps a deleted card\'s id in place', () => {
  const a = col('a', [f('Title')]), c = col('c', [f('Body')])
  // 'b' was deleted: it is in the ids but has no column on the board
  assert.deepEqual(extendComparison(['a', 'b'], [a], [c]), { ids: ['a', 'b', 'c'] })
})

test('extendComparison refuses an add past MAX_COMPARE_FIELDS and allows one that reaches it', () => {
  const many = (id: string, count: number) => col(id, Array.from({ length: count }, (_, i) => f(`${id}${i}`)))
  const a = many('a', 200), b = many('b', 200)
  assert.deepEqual(extendComparison(['a', 'b'], [a, b], [many('c', MAX_COMPARE_FIELDS - 400)]), { ids: ['a', 'b', 'c'] })
  assert.deepEqual(extendComparison(['a', 'b'], [a, b], [many('c', MAX_COMPARE_FIELDS - 399)]), { tooLarge: MAX_COMPARE_FIELDS + 1 })
  // Nothing new to add is never refused, whatever the size
  assert.deepEqual(extendComparison(['a', 'b'], [many('a', 400), many('b', 400)], [a]), { ids: ['a', 'b'] })
})
