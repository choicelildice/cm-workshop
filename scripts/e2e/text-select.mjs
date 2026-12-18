#!/usr/bin/env node
/**
 * End-to-end proof that dragging on the board never selects page text, while
 * text fields on cards and stickies still do.
 *
 *   a) a box-drag across two cards and a sticky, ending on the sticky,
 *      selects all three, and the toolbar shows with no text selection
 *      anywhere on the page
 *   b) a box-drag that ends on the toolbar's buttons selects no text, nor
 *      does a second drag across every toolbar label while it shows
 *   c) with the comparison matrix open, a drag from the board into the
 *      matrix selects no text, and a drag within the matrix still selects
 *      its text
 *   d) a drag inside a sticky being edited still selects its text, and so
 *      does a drag inside a card's title while renaming and inside a field
 *      name while editing it
 *   e) a drag that starts off the board, in the header, and ends on the
 *      toolbar selects none of the toolbar's labels
 *   f) a double-click on a toolbar button selects none of its label and
 *      leaves the board's zoom and position alone
 *   g) the Space ID in the import dialog still selects
 *
 * "No text selection" is the selection's type, not its string: Chrome
 * anchors a drag from the board inside the toolbar and paints the labels as
 * selected while getSelection().toString() is still empty.
 *
 * Usage, against a PRODUCTION build (dev mode double-runs effects):
 *   npm run build && PORT=3124 npm run start &
 *   node scripts/e2e/text-select.mjs            # defaults to http://localhost:3124
 *
 * Needs Google Chrome installed (launched through playwright-core's `chrome`
 * channel) and APP_PASSWORD in .env.local, or a server started with
 * ALLOW_NO_PASSWORD=1 and no code. Exits non-zero on any failure.
 */
import { launch, openApp } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:3124'
const CANVAS = '[data-tour="canvas"]'
const TOOLBAR = '[data-testid="selection-toolbar"]'
const MATRIX = '[data-testid="compare-matrix"]'
const browser = await launch()
const { page } = await openApp(browser, base)
page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 200)))
const fails = []
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra !== undefined ? `  [${JSON.stringify(extra)}]` : ''}`)
  if (!cond) fails.push(name)
}
await page.evaluate(() => {
  const id = 'text-select'
  let n = 0
  const f = (name) => ({ id: `f${++n}`, name, type: 'text', required: false, isArray: false })
  const ct = (id, label, x, fields) => ({ id, type: 'contentType', position: { x, y: 200 }, data: { label, fields } })
  localStorage.setItem('cm-workshop-projects', JSON.stringify([{ id, name: 'Text select', updatedAt: 1 }]))
  localStorage.setItem(`cm-workshop-project-${id}`, JSON.stringify({ nodes: [
    ct('c1', 'Alpha', 0, [f('Title'), f('Slug')]),
    ct('c2', 'Beta', 400, [f('Title'), f('Body')]),
    { id: 's1', type: 'sticky', position: { x: 800, y: 200 }, width: 200, height: 150, data: { text: 'sticky words here', color: '#FFCEE0' } },
  ], edges: [] }))
  localStorage.setItem('cm-workshop-current', id)
  localStorage.setItem('cm-workshop-tour-seen', '1')
  localStorage.setItem('cm-workshop-nav-hint-seen', '1')
  localStorage.setItem('cm-workshop-cards-hint-seen', '1')
})
await page.goto(base + '/'); await page.waitForSelector(CANVAS); await page.waitForTimeout(1500)

const box = (sel) => page.locator(sel).first().boundingBox()
const node = (id) => `.react-flow__node[data-id="${id}"]`
const selectedIds = () => page.evaluate(() => [...document.querySelectorAll('.react-flow__node.selected')].map((n) => n.dataset.id).sort())
/** The page's text selection; `none` when nothing is selected beyond a caret. Whether it touches the toolbar or matrix is reported for a failure. */
const textSelection = () => page.evaluate(([toolbar, matrix]) => {
  const s = window.getSelection()
  const touches = (sel) => { const el = document.querySelector(sel); return !!el && !!s && s.containsNode(el, true) }
  return {
    none: !s || (s.type !== 'Range' && s.toString() === ''),
    type: s?.type, text: s?.toString().slice(0, 60),
    toolbar: touches(toolbar), matrix: touches(matrix),
  }
}, [TOOLBAR, MATRIX])
const noText = async (name) => { const t = await textSelection(); check(name, t.none, t) }
const clear = async () => {
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.getSelection()?.removeAllRanges())
  await page.waitForTimeout(200)
}
const drag = async (from, to) => {
  await page.mouse.move(from.x, from.y); await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 12 }); await page.mouse.up()
  await page.waitForTimeout(300)
}
const rowBottom = async () => Math.max(...(await Promise.all(['c1', 'c2', 's1'].map((id) => box(node(id))))).map((r) => r.y + r.height))
/** Starts on empty board below the row and sweeps up through every header. */
const sweepRow = async (to) => {
  const a = await box(node('c1')), s = await box(node('s1'))
  await drag({ x: a.x + 20, y: (await rowBottom()) + 40 }, to ?? { x: s.x + s.width / 2, y: s.y + s.height / 2 })
}

// a) box-drag across the row, ending on the sticky
await sweepRow()
check('a) the box selects both cards and the sticky', JSON.stringify(await selectedIds()) === '["c1","c2","s1"]', await selectedIds())
check('a) ...the toolbar shows', await page.locator(TOOLBAR).isVisible())
await noText('a) ...and no page text is selected')

// b) a drag that ends on the toolbar's buttons, then one across all of them
const del = await box(`${TOOLBAR} button:has-text("Delete")`)
const cmp = await box(`${TOOLBAR} button:has-text("Compare")`)
await page.evaluate(() => window.getSelection()?.removeAllRanges())
await sweepRow({ x: del.x + del.width / 2, y: del.y + del.height / 2 })
await noText('b) a drag ending on the toolbar buttons selects no text')
await page.evaluate(() => window.getSelection()?.removeAllRanges())
await drag({ x: cmp.x - 60, y: (await rowBottom()) + 40 }, { x: del.x + del.width + 10, y: del.y + del.height / 2 })
await noText('b) ...nor one sweeping across every toolbar label')

// c) drag from the board into the open comparison matrix
await clear()
const a = await box(node('c1')), b = await box(node('c2'))
await drag({ x: a.x + a.width - 20, y: (await rowBottom()) + 40 }, { x: b.x + 20, y: a.y + 8 })
const compare = page.locator(`${TOOLBAR} button:has-text("Compare")`)
if (await compare.count()) await compare.click()
await page.waitForTimeout(300)
const matrix = await box(MATRIX)
check('c) the comparison matrix is open', matrix !== null)
if (matrix) {
  const cv = await box(CANVAS)
  await page.evaluate(() => window.getSelection()?.removeAllRanges())
  await drag({ x: cv.x + cv.width * 0.5, y: cv.y + cv.height * 0.85 }, { x: matrix.x + matrix.width / 2, y: matrix.y + matrix.height / 2 })
  await noText('c) a drag from the board into the matrix selects no text')
  const summary = await box('[data-testid="compare-summary"]')
  await page.evaluate(() => window.getSelection()?.removeAllRanges())
  await drag({ x: summary.x + 2, y: summary.y + 6 }, { x: summary.x + summary.width - 2, y: summary.y + 6 })
  const inMatrix = await textSelection()
  check('c) a drag within the matrix still selects its text', inMatrix.type === 'Range' && inMatrix.text.length > 0, inMatrix)
  await page.keyboard.press('Escape'); await page.waitForTimeout(200)
}
await clear()

// d) text fields keep their own selection
const s = await box(node('s1'))
await page.mouse.dblclick(s.x + s.width / 2, s.y + s.height / 2); await page.waitForTimeout(300)
const area = `${node('s1')} textarea`
check('d) double-click opens the sticky for editing', (await page.locator(area).count()) === 1)
if (await page.locator(area).count()) {
  const t = await box(area)
  await page.evaluate((sel) => document.querySelector(sel).setSelectionRange(0, 0), area)
  // Diagonally, since the note's font is fitted to its size, and clear of
  // the corner resize handles and the top-right buttons
  await drag({ x: t.x + t.width - 20, y: t.y + t.height - 20 }, { x: t.x + 20, y: t.y + 20 })
  const span = await page.evaluate((sel) => { const el = document.querySelector(sel); return el.selectionEnd - el.selectionStart }, area)
  check('d) a drag inside the sticky text selects it', span > 0, span)
  await page.keyboard.press('Escape'); await page.waitForTimeout(200)
}
const header = await box(`${node('c2')} div.rounded-t-lg`)
await page.mouse.dblclick(header.x + 30, header.y + header.height / 2); await page.waitForTimeout(300)
const rename = `${node('c2')} div.rounded-t-lg input`
check('d) double-click on a header starts a rename', (await page.locator(rename).count()) === 1)
if (await page.locator(rename).count()) {
  const t = await box(rename)
  await page.evaluate((sel) => document.querySelector(sel).setSelectionRange(0, 0), rename)
  await drag({ x: t.x + 1, y: t.y + t.height / 2 }, { x: t.x + t.width - 2, y: t.y + t.height / 2 })
  const span = await page.evaluate((sel) => { const el = document.querySelector(sel); return el.selectionEnd - el.selectionStart }, rename)
  check('d) a drag inside the title being renamed selects it', span > 0, span)
  await page.keyboard.press('Escape'); await page.waitForTimeout(200)
}
const row = await box(`${node('c1')} [data-field-row]`)
await page.mouse.dblclick(row.x + row.width / 2, row.y + row.height / 2); await page.waitForTimeout(300)
const fieldName = `${node('c1')} input.flex-1`
check('d) double-click on a field opens its editor', (await page.locator(fieldName).count()) === 1)
if (await page.locator(fieldName).count()) {
  const t = await box(fieldName)
  await page.evaluate((sel) => document.querySelector(sel).setSelectionRange(0, 0), fieldName)
  await drag({ x: t.x + 4, y: t.y + t.height / 2 }, { x: t.x + t.width - 4, y: t.y + t.height / 2 })
  const span = await page.evaluate((sel) => { const el = document.querySelector(sel); return el.selectionEnd - el.selectionStart }, fieldName)
  check('d) a drag inside the field name being edited selects it', span > 0, span)
  await page.keyboard.press('Escape'); await page.waitForTimeout(200)
}
await clear()

// e) from the header onto the toolbar: the selection covers header text but
// none of the toolbar's labels
await sweepRow()
const title = await box('text=CM Workshop')
const del2 = await box(`${TOOLBAR} button:has-text("Delete")`)
await page.evaluate(() => window.getSelection()?.removeAllRanges())
await drag({ x: title.x + 2, y: title.y + title.height / 2 }, { x: del2.x + del2.width / 2, y: del2.y + del2.height / 2 })
const fromHeader = await textSelection()
check('e) a drag from the header onto the toolbar selects none of its labels', !/Compare|Duplicate|Delete/.test(fromHeader.text ?? ''), fromHeader)
await page.evaluate(() => window.getSelection()?.removeAllRanges())

// f) a double-click on the toolbar: Kind only toggles its menu
const kind = await box(`${TOOLBAR} button:has-text("Kind")`)
const viewport = () => page.evaluate(() => document.querySelector('.react-flow__viewport').style.transform)
const before = await viewport()
await page.evaluate(() => window.getSelection()?.removeAllRanges())
await page.mouse.dblclick(kind.x + kind.width - 8, kind.y + kind.height / 2)
await page.waitForTimeout(400)
await noText('f) a double-click on a toolbar label selects none of it')
check('f) ...and does not zoom or move the board', (await viewport()) === before, { before, after: await viewport() })

// g) dialogs are off the board and keep their own selection
await clear()
await page.locator('[data-tour="import"]').click(); await page.waitForTimeout(300)
const space = page.locator('input[placeholder="e.g. abc123xyz"]')
check('g) the import dialog opens on its Space ID', (await space.count()) === 1)
if (await space.count()) {
  await space.fill('abc123xyz')
  const t = await space.boundingBox()
  await page.evaluate(() => { const el = document.querySelector('input[placeholder="e.g. abc123xyz"]'); el.setSelectionRange(0, 0) })
  await drag({ x: t.x + 6, y: t.y + t.height / 2 }, { x: t.x + t.width - 6, y: t.y + t.height / 2 })
  const span = await page.evaluate(() => { const el = document.querySelector('input[placeholder="e.g. abc123xyz"]'); return el.selectionEnd - el.selectionStart })
  check('g) a drag inside the Space ID selects it', span > 0, span)
}

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
