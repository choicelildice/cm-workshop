#!/usr/bin/env node
/**
 * End-to-end proof of adding to a comparison while it is open.
 *
 * Hero and Landing are compared from the toolbar; Advert, Promo and Card are
 * not, and a sticky sits at the end of the row. Then:
 *   a) Cmd-click and Shift-click on a type outside the matrix each add a
 *      column at the right, the card is selected and its badge shows that
 *      column's number; a Cmd-click on a box-selected type adds it and
 *      leaves it selected, where React Flow's toggle alone would deselect it
 *   b) a Cmd-click on a compared card leaves the columns as they are
 *   c) a plain click on a compared card narrows the selection, and the
 *      matrix is unchanged
 *   d) box-selecting types leaves the columns as they are; Add selected
 *      then adds only the ones not yet compared
 *   e) × removes a column and its badge, and there is no × at 2 columns
 *   f) a click on empty canvas deselects and leaves the matrix open; Esc
 *      closes it, and so does Close, and the badges go with it
 *   g) a Cmd-click on a sticky or an image leaves the matrix alone
 *   h) an add that would pass 500 fields is refused with a notice, and the
 *      matrix is unchanged
 *   i) the stored board is unchanged throughout: no badge, no compare state.
 *      With three columns open, a reload shows a plain board that still
 *      saves, and switching to another project and back shows no matrix and
 *      no badges and changes neither stored board
 *   j) a comparison whose cards were deleted down to one is not live: arrow
 *      keys nudge again, and a Cmd-click on a type opens no matrix
 *
 * Usage, against a PRODUCTION build (dev mode double-runs effects):
 *   npm run build && PORT=3124 npm run start &
 *   node scripts/e2e/compare-add.mjs http://localhost:3124
 *
 * Needs Google Chrome; logs in with APP_PASSWORD when the server asks (see
 * lib.mjs). Exits non-zero on any failure.
 */
import { launch, openApp } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:3123'
const CANVAS = '[data-tour="canvas"]'
const TOOLBAR = '[data-testid="selection-toolbar"]'
const MATRIX = '[data-testid="compare-matrix"]'
const fails = []
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra !== undefined ? `  [${JSON.stringify(extra)}]` : ''}`)
  if (!cond) fails.push(name)
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
/** Paths at which two stored boards differ, for a failing check's report. */
const diff = (x, y, at = '') => {
  if (JSON.stringify(x) === JSON.stringify(y)) return []
  if (typeof x !== 'object' || typeof y !== 'object' || x === null || y === null) return [`${at}: ${JSON.stringify(x)} -> ${JSON.stringify(y)}`]
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].flatMap((k) => diff(x[k], y[k], `${at}.${Array.isArray(x) ? (x[k]?.id ?? k) : k}`))
}
const sameBoard = (x, y) => diff(x, y).length === 0

/**
 * Seeds one board and opens it, with a second one-card project, Other, to
 * switch to. `nodes` are built in the page from plain specs; an image has no
 * stored picture, so it shows as an empty frame.
 */
async function seed(page, id, specs) {
  await page.evaluate(({ id, specs }) => {
    let n = 0
    const f = (name) => ({ id: `f${++n}`, name, type: 'text', required: false, isArray: false })
    const nodes = specs.map((s) => (s.sticky
      ? { id: s.id, type: 'sticky', position: { x: s.x, y: s.y }, width: 200, height: 150, data: { text: 'note', color: '#FFCEE0' } }
      : s.image
        ? { id: s.id, type: 'image', position: { x: s.x, y: s.y }, data: { label: 'pic.png' } }
        : { id: s.id, type: 'contentType', position: { x: s.x, y: s.y }, data: { label: s.label, fields: s.fields.map(f) } }))
    localStorage.clear()
    localStorage.setItem('cm-workshop-projects', JSON.stringify([{ id, name: id, updatedAt: 1 }, { id: 'other', name: 'Other', updatedAt: 1 }]))
    localStorage.setItem(`cm-workshop-project-${id}`, JSON.stringify({ nodes, edges: [] }))
    localStorage.setItem('cm-workshop-project-other', JSON.stringify({ nodes: [{ id: 'o1', type: 'contentType', position: { x: 0, y: 0 }, data: { label: 'Elsewhere', fields: [f('Title')] } }], edges: [] }))
    localStorage.setItem('cm-workshop-current', id)
    localStorage.setItem('cm-workshop-tour-seen', '1')
    localStorage.setItem('cm-workshop-nav-hint-seen', '1')
    localStorage.setItem('cm-workshop-cards-hint-seen', '1')
  }, { id, specs })
  await page.goto(base + '/'); await page.waitForSelector(CANVAS); await page.waitForTimeout(1500)
}

const browser = await launch()
const { context, page } = await openApp(browser, base)
page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 200)))

// One row, so the matrix in the bottom-left corner covers none of it.
// Spacer sits at the far left, where the field library floats over the board.
await seed(page, 'cadd', [
  { id: 'spacer', label: 'Spacer', x: -450, y: 0, fields: [] },
  { id: 'hero', label: 'Hero', x: 0, y: 0, fields: ['Title', 'Body'] },
  { id: 'landing', label: 'Landing', x: 260, y: 0, fields: ['Title', 'Slug'] },
  { id: 'advert', label: 'Advert', x: 520, y: 0, fields: ['Title'] },
  { id: 'promo', label: 'Promo', x: 780, y: 0, fields: ['Title', 'CTA'] },
  { id: 'card', label: 'Card', x: 1040, y: 0, fields: ['Title'] },
  { id: 'note', sticky: true, x: 1300, y: 0 },
  { id: 'pic', image: true, x: 1560, y: 0 },
])

const node = (id) => `.react-flow__node[data-id="${id}"]`
const centre = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
const topmostIn = (p, sel) => page.evaluate(({ p, sel }) => !!document.elementFromPoint(p.x, p.y)?.closest(sel), { p, sel })
const selectedIds = () => page.evaluate(() => [...document.querySelectorAll('.react-flow__node.selected')].map((n) => n.dataset.id).sort())
const columns = () => page.evaluate((m) => [...document.querySelectorAll(`${m} [data-testid="compare-column"] span.truncate`)].map((s) => s.textContent), MATRIX)
const badges = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-compare-badge]')].map((b) => [b.closest('.react-flow__node').dataset.id, b.textContent])))
const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('cm-workshop-project-cadd')))
const header = async (id) => {
  const b = await page.locator(`${node(id)} .rounded-t-lg`).boundingBox()
  return { x: b.x + Math.min(30, b.width / 2), y: centre(b).y }
}
const clickOn = async (id, modifier) => {
  const p = id === 'note' || id === 'pic' ? centre(await page.locator(node(id)).boundingBox()) : await header(id)
  if (!(await topmostIn(p, node(id)))) check(`(setup) ${id} is the topmost element at its click point`, false, p)
  if (modifier) await page.keyboard.down(modifier)
  await page.mouse.click(p.x, p.y)
  if (modifier) await page.keyboard.up(modifier)
  await page.waitForTimeout(300)
}
/**
 * A box from below the cards, on empty canvas, swept up through their headers.
 * It starts below rather than above, where the selection toolbar floats.
 */
const boxOver = async (ids) => {
  const boxes = await Promise.all(ids.map((id) => page.locator(node(id)).boundingBox()))
  const left = Math.min(...boxes.map((b) => b.x)), right = Math.max(...boxes.map((b) => b.x + b.width))
  const top = Math.min(...boxes.map((b) => b.y)), bottom = Math.max(...boxes.map((b) => b.y + b.height))
  const start = { x: left + 10, y: bottom + 30 }
  if (!(await topmostIn(start, '.react-flow__pane'))) check('(setup) the box starts on empty canvas', false, start)
  await page.mouse.move(start.x, start.y); await page.mouse.down()
  await page.mouse.move(right - 10, top + 8, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(300)
}
const cv = await page.locator(CANVAS).boundingBox()
const empty = { x: cv.x + cv.width * 0.8, y: cv.y + cv.height * 0.85 }
const clickEmpty = async () => { await page.mouse.click(empty.x, empty.y); await page.waitForTimeout(250) }

const baseline = await stored()
check('seed: six cards, a sticky and an image', (await page.locator('.react-flow__node').count()) === 8)
check('seed: the empty-canvas point is clear', await topmostIn(empty, '.react-flow__pane'))

// Open the comparison from the toolbar
await clickOn('hero'); await clickOn('landing', 'Shift')
await page.locator(`${TOOLBAR} button:has-text("Compare")`).click(); await page.waitForTimeout(400)
check('open: Hero and Landing are compared', same(await columns(), ['Hero', 'Landing']), await columns())
check('open: each compared card shows its column number', same(await badges(), { hero: '1', landing: '2' }), await badges())

// a) Cmd-click and Shift-click add on the right
await clickOn('advert', 'Meta')
check('a) Cmd-click on Advert adds it as column 3', same(await columns(), ['Hero', 'Landing', 'Advert']) && (await badges()).advert === '3', { cols: await columns(), badges: await badges() })
check('a) ...and Advert is selected', (await selectedIds()).includes('advert'), await selectedIds())
await clickOn('promo', 'Shift')
check('a) Shift-click on Promo adds it as column 4', same(await columns(), ['Hero', 'Landing', 'Advert', 'Promo']) && (await badges()).promo === '4', { cols: await columns(), badges: await badges() })
check('a) ...and Promo is selected', (await selectedIds()).includes('promo'), await selectedIds())
await boxOver(['card'])
check('a) Card is box-selected', same(await selectedIds(), ['card']), await selectedIds())
await clickOn('card', 'Meta')
check('a) a Cmd-click on the box-selected Card adds it as column 5', same(await columns(), ['Hero', 'Landing', 'Advert', 'Promo', 'Card']) && (await badges()).card === '5', await columns())
check('a) ...and Card stays selected', (await selectedIds()).includes('card'), await selectedIds())

// b) a Cmd-click on a compared card changes the selection only
const five = await columns()
const beforeB = await selectedIds()
await clickOn('hero', 'Meta')
check('b) a Cmd-click on compared Hero leaves the columns as they are', same(await columns(), five), await columns())
check('b) ...and toggles Hero in the selection', (await selectedIds()).includes('hero') !== beforeB.includes('hero'), { before: beforeB, after: await selectedIds() })

// c) a plain click narrows the selection; the matrix stays
await clickOn('landing')
check('c) a plain click on compared Landing selects only Landing', same(await selectedIds(), ['landing']), await selectedIds())
check('c) ...and the matrix is unchanged', same(await columns(), five), await columns())

// e) × removes a column, down to two
const removeButtons = () => page.locator(`${MATRIX} [data-testid="compare-remove"]`)
check('e) every column has a × at 5 columns', (await removeButtons().count()) === 5)
await page.locator(`${MATRIX} [title="Remove Card from the comparison"]`).click(); await page.waitForTimeout(300)
check('e) × removes Card’s column', same(await columns(), ['Hero', 'Landing', 'Advert', 'Promo']), await columns())
check('e) ...and its badge', !('card' in (await badges())), await badges())
await page.locator(`${MATRIX} [title="Remove Promo from the comparison"]`).click(); await page.waitForTimeout(300)
await page.locator(`${MATRIX} [title="Remove Advert from the comparison"]`).click(); await page.waitForTimeout(300)
check('e) at two columns there is no ×', same(await columns(), ['Hero', 'Landing']) && (await removeButtons().count()) === 0, { cols: await columns(), x: await removeButtons().count() })

// d) a box selection changes the selection only; Add selected adds the new ones
const addSelected = page.locator(`${MATRIX} [data-testid="compare-add-selected"]`)
await boxOver(['landing', 'advert', 'promo'])
check('d) the box selects Landing, Advert and Promo', same(await selectedIds(), ['advert', 'landing', 'promo']), await selectedIds())
check('d) ...and leaves the columns as they are', same(await columns(), ['Hero', 'Landing']), await columns())
const addLabel = (await addSelected.count()) ? (await addSelected.textContent())?.trim() : null
check('d) Add selected counts only the two not yet compared', addLabel === 'Add selected (2)', addLabel)
if (addLabel) { await addSelected.click(); await page.waitForTimeout(300) }
check('d) Add selected adds Advert and Promo only', same(await columns(), ['Hero', 'Landing', 'Advert', 'Promo']), await columns())
check('d) ...and then has nothing left to add', (await addSelected.count()) === 0)

// g) a sticky never joins
await clickOn('note', 'Meta')
check('g) a Cmd-click on the sticky leaves the matrix alone', same(await columns(), ['Hero', 'Landing', 'Advert', 'Promo']), await columns())
check('g) ...and only changes the selection', (await selectedIds()).includes('note'), await selectedIds())
await clickOn('pic', 'Meta')
check('g) a Cmd-click on the image leaves the matrix alone', same(await columns(), ['Hero', 'Landing', 'Advert', 'Promo']), await columns())
check('g) ...and only changes the selection', (await selectedIds()).includes('pic'), await selectedIds())

// i) the board in storage, with the matrix open and badges showing
await page.waitForTimeout(600)
let now = await stored()
check('i) with four columns and badges showing, the stored board is unchanged', sameBoard(baseline, now), { diff: diff(baseline, now) })
check('i) ...and no stored card carries a badge', now.nodes.every((n) => !('compareColumn' in n.data)))

// f) an empty-canvas click leaves it open; Esc closes it, and so does Close
await clickEmpty()
check('f) a click on empty canvas deselects', (await selectedIds()).length === 0, await selectedIds())
check('f) ...and leaves the matrix and its badges as they were', same(await columns(), ['Hero', 'Landing', 'Advert', 'Promo']) && Object.keys(await badges()).length === 4, { cols: await columns(), badges: await badges() })
await page.keyboard.press('Escape'); await page.waitForTimeout(300)
check('f) Esc closes the matrix and the badges go', (await page.locator(MATRIX).count()) === 0 && Object.keys(await badges()).length === 0, await badges())
await clickOn('hero'); await clickOn('landing', 'Shift')
await page.locator(`${TOOLBAR} button:has-text("Compare")`).click(); await page.waitForTimeout(400)
await page.locator(`${MATRIX} button:has-text("Close")`).click(); await page.waitForTimeout(300)
check('f) Close closes it too', (await page.locator(MATRIX).count()) === 0 && Object.keys(await badges()).length === 0)
await clickEmpty(); await page.waitForTimeout(600)
now = await stored()
check('i) after the comparison closes, the stored board is unchanged', sameBoard(baseline, now), { diff: diff(baseline, now) })

// i) reload and project switch with three columns open
const openThree = async () => {
  await clickOn('hero'); await clickOn('landing', 'Shift')
  await page.locator(`${TOOLBAR} button:has-text("Compare")`).click(); await page.waitForTimeout(400)
  await clickOn('advert', 'Meta')
}
const plainBoard = async () => (await page.locator(MATRIX).count()) === 0 && Object.keys(await badges()).length === 0
await openThree()
await page.waitForTimeout(600)
now = await stored()
check('i) with three columns open, badges show and the stored board is unchanged', same(await badges(), { hero: '1', landing: '2', advert: '3' }) && sameBoard(baseline, now), { badges: await badges(), diff: diff(baseline, now) })
await page.reload(); await page.waitForSelector(CANVAS); await page.waitForTimeout(1500)
check('i) after a reload there is no matrix and no badge', await plainBoard(), await badges())
check('i) ...and saving is not paused', (await page.locator('[data-testid="save-paused"]').count()) === 0)
check('i) ...and the stored board is unchanged', sameBoard(baseline, await stored()), { diff: diff(baseline, await stored()) })
await clickOn('hero'); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(800)
const movedHero = { ...baseline, nodes: baseline.nodes.map((n) => (n.id === 'hero' ? { ...n, position: { ...n.position, x: n.position.x + 5 }, dragging: false } : n)) }
now = await stored()
// React Flow's keyboard nudge also stores its own dragging: false (ROADMAP Later)
check('i) ...and a nudge after it is saved', sameBoard(movedHero, now), { diff: diff(movedHero, now) })
await page.keyboard.press('ControlOrMeta+z'); await page.waitForTimeout(800)
const switchTo = async (name) => {
  await page.locator('[title="Switch project"]').click(); await page.waitForTimeout(200)
  await page.locator(`button:has-text("${name}")`).last().click(); await page.waitForTimeout(1500)
}
// A board's first open stores React Flow's measured sizes on its cards, as on
// main, so Other is visited once before its stored copy is taken
await switchTo('Other'); await switchTo('cadd')
const otherBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('cm-workshop-project-other')))
const caddBefore = await stored()
await clickEmpty(); await openThree()
await switchTo('Other')
check('i) switching to Other with a comparison open shows no matrix and no badge', (await page.locator(node('o1')).count()) === 1 && await plainBoard(), await badges())
await switchTo('cadd')
check('i) ...and switching back shows a plain board too', (await page.locator(node('hero')).count()) === 1 && await plainBoard(), await badges())
await page.waitForTimeout(600)
const otherAfter = await page.evaluate(() => JSON.parse(localStorage.getItem('cm-workshop-project-other')))
check('i) ...and neither stored board changed', sameBoard(caddBefore, await stored()) && sameBoard(otherBefore, otherAfter), { cadd: diff(caddBefore, await stored()), other: diff(otherBefore, otherAfter) })

// j) a comparison deleted down to one card. Empty types delete without a confirm.
await seed(page, 'cghost', [
  { id: 'spacer', label: 'Spacer', x: -450, y: 0, fields: [] },
  { id: 'g1', label: 'Gee One', x: 0, y: 0, fields: [] },
  { id: 'g2', label: 'Gee Two', x: 260, y: 0, fields: [] },
  { id: 'keep', label: 'Keep', x: 520, y: 0, fields: ['Title'] },
])
const ghostStored = () => page.evaluate(() => JSON.parse(localStorage.getItem('cm-workshop-project-cghost')))
await clickOn('g1'); await clickOn('g2', 'Shift')
await page.locator(`${TOOLBAR} button:has-text("Compare")`).click(); await page.waitForTimeout(400)
check('j) Gee One and Gee Two are compared', same(await columns(), ['Gee One', 'Gee Two']), await columns())
const g2h = await page.locator(`${node('g2')} .rounded-t-lg`).boundingBox()
await page.mouse.move(g2h.x + g2h.width / 2, centre(g2h).y); await page.waitForTimeout(200)
await page.locator(`${node('g2')} [title="Delete content type"]`).click({ force: true }); await page.waitForTimeout(400)
check('j) with Gee Two deleted, the matrix and the badges are gone', (await page.locator(node('g2')).count()) === 0 && await plainBoard(), await badges())
await boxOver(['g1'])
const g1x = (await ghostStored()).nodes.find((n) => n.id === 'g1').position.x
await page.keyboard.press('ArrowRight'); await page.waitForTimeout(800)
const g1after = (await ghostStored()).nodes.find((n) => n.id === 'g1').position.x
check('j) the board’s arrow keys nudge a box-selected card again', g1after === g1x + 5, { before: g1x, after: g1after })
await clickOn('keep', 'Meta')
check('j) a Cmd-click on another type opens no matrix and adds no badge', await plainBoard(), await badges())
check('j) ...and only changes the selection', same(await selectedIds(), ['g1', 'keep']), await selectedIds())

// h) the 500-field limit. Spacer sits above, so the toolbar has room over the tall cards.
const many = (prefix, count) => Array.from({ length: count }, (_, i) => `${prefix} ${i + 1}`)
await seed(page, 'cbig', [
  { id: 'spacer', label: 'Spacer', x: 0, y: -600, fields: [] },
  { id: 'big1', label: 'Big One', x: 0, y: 0, fields: many('A', 250) },
  { id: 'big2', label: 'Big Two', x: 260, y: 0, fields: many('B', 250) },
  { id: 'mini', label: 'Mini', x: 520, y: 0, fields: ['Title'] },
])
await clickOn('big1'); await clickOn('big2', 'Shift')
await page.locator(`${TOOLBAR} button:has-text("Compare")`).click(); await page.waitForTimeout(800)
check('h) two types at 500 fields between them open the matrix', same(await columns(), ['Big One', 'Big Two']), await columns())
await clickOn('mini', 'Meta')
const notice = await page.locator('[data-testid="board-notice"]').textContent().catch(() => null)
check('h) a Cmd-click that would make 501 fields is refused with a notice', /Not added/.test(notice ?? '') && /501 fields/.test(notice ?? ''), notice)
check('h) ...and the matrix is unchanged', same(await columns(), ['Big One', 'Big Two']) && !('mini' in (await badges())), await columns())

await context.close()
await browser.close()
if (fails.length) {
  console.log(`\n${fails.length} failed`)
  process.exit(1)
}
console.log('\nAll compare-add checks passed')
