#!/usr/bin/env node
/**
 * End-to-end proof of multi-select and Miro-style navigation on the board.
 *
 *   a) a plain drag on empty canvas draws a box that takes every card it
 *      touches, not only cards wholly inside it, and a selected card shows
 *      the blue ring
 *   b) Shift-click on a card header adds it to the selection without
 *      starting an incoming-reference trace
 *   c) Shift-click on a selected card removes it, and its ring goes
 *   d) dragging one selected card moves the whole selection; unselected
 *      cards stay put
 *   e) a plain header click selects only that card and starts no trace,
 *   f) Cmd-click on a header selects the card and starts no trace and no
 *      comparison
 *   g) a box over a card and a sticky selects both, Backspace deletes them
 *      in one go, undo brings both back
 *   h) a plain drag over empty canvas selects nothing and does not pan;
 *      Shift-drag still selects; scroll pans; Cmd+scroll zooms; Space+drag,
 *      right-drag and middle-drag pan
 *   i) a user past the tour sees the navigation notice once; dismissed, it
 *      stays away on reload
 *   j) the selection toolbar: present for one selected card and for two;
 *      Compare opens the comparison matrix, a click on empty canvas leaves it
 *      open and Escape closes it; Kind recolours every selected card in one
 *      undo step; Duplicate copies them all and selects the copies; Delete
 *      removes the selection
 *
 * Usage, against a PRODUCTION build (dev mode double-runs effects):
 *   npm run build && PORT=3123 npm run start &
 *   node scripts/e2e/multi-select.mjs            # defaults to http://localhost:3123
 *   node scripts/e2e/multi-select.mjs http://localhost:3000
 *
 * Needs Google Chrome installed (launched through playwright-core's `chrome`
 * channel) and APP_PASSWORD in .env.local. Exits non-zero on any failure.
 * Timing relies on fixed sleeps around React state updates (see lib.mjs).
 */
import { launch, openApp } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:3123'
const CANVAS = '[data-tour="canvas"]'
const browser = await launch()
const { page } = await openApp(browser, base)
page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 200)))
const fails = []
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra !== undefined ? `  [${JSON.stringify(extra)}]` : ''}`)
  if (!cond) fails.push(name)
}
// Four items in a 2x2 grid: two cards in a row (for the clipping box), a
// third card and a sticky below (for the mixed delete).
await page.evaluate(() => {
  const id = 'multi-select'
  localStorage.setItem('cm-workshop-projects', JSON.stringify([{ id, name: 'MS', updatedAt: 1 }]))
  localStorage.setItem(`cm-workshop-project-${id}`, JSON.stringify({ nodes: [
    { id: 'c1', type: 'contentType', position: { x: 0, y: 0 }, data: { label: 'Alpha', fields: [] } },
    { id: 'c2', type: 'contentType', position: { x: 400, y: 0 }, data: { label: 'Beta', fields: [] } },
    { id: 'c3', type: 'contentType', position: { x: 0, y: 500 }, data: { label: 'Gamma', fields: [] } },
    { id: 's1', type: 'sticky', position: { x: 400, y: 500 }, width: 200, height: 150, data: { text: 'note', color: '#FFCEE0' } },
  ], edges: [] }))
  localStorage.setItem('cm-workshop-current', id)
  localStorage.setItem('cm-workshop-tour-seen', '1')
  // Only the navigation notice is under test here; the cards notice would follow it on reload
  localStorage.setItem('cm-workshop-cards-hint-seen', '1')
})
await page.goto(base + '/'); await page.waitForSelector(CANVAS); await page.waitForTimeout(1200)
const box = async (sel) => page.locator(sel).first().boundingBox()
const node = (id) => `.react-flow__node[data-id="${id}"]`
const selectedIds = () => page.evaluate(() => [...document.querySelectorAll('.react-flow__node.selected')].map((n) => n.dataset.id).sort())
/** The card's own box-shadow; the selection ring is 2px of #1773eb at 50%. */
const ring = (id) => page.evaluate((id) => getComputedStyle(document.querySelector(`.react-flow__node[data-id="${id}"] > div`)).boxShadow, id)
const cv = await box(CANVAS)
const empty = { x: cv.x + cv.width * 0.5, y: cv.y + cv.height * 0.55 }

// A box has to start on empty canvas: a press on a card drags the card, as in
// Miro. This one starts below Alpha and clips Alpha's bottom-right and Beta's
// bottom-left only.
const clipBoth = async (modifier) => {
  // The cards' bottoms need not be aligned (step d moves Alpha), so the box
  // spans from below the lower one to just inside the higher one.
  // Sweeps up through both cards' headers: a box counts a card when it
  // reaches the header or a fifth of it (lib/box-select)
  const a = await box(node('c1')), b = await box(node('c2'))
  const bottoms = [a.y + a.height, b.y + b.height]
  if (modifier) await page.keyboard.down(modifier)
  await page.mouse.move(a.x + a.width - 20, Math.max(...bottoms) + 40); await page.mouse.down()
  await page.mouse.move(b.x + 20, Math.min(a.y, b.y) + 8, { steps: 10 }); await page.mouse.up()
  if (modifier) await page.keyboard.up(modifier)
  await page.waitForTimeout(300)
}
// a) partial box by plain drag
let a = await box(node('c1')), b = await box(node('c2'))
await clipBoth()
check('a) partial box takes the two cards whose headers it reaches', JSON.stringify(await selectedIds()) === '["c1","c2"]', await selectedIds())
check('a) selected card shows a ring', (await ring('c1')).includes('rgba(23, 115, 235, 0.5)'), await ring('c1'))

// b) shift-click Gamma header adds it, no trace started
let g = await box(node('c3'))
await page.keyboard.down('Shift'); await page.mouse.click(g.x + g.width / 2, g.y + 12); await page.keyboard.up('Shift'); await page.waitForTimeout(300)
check('b) shift-click adds a third card', JSON.stringify(await selectedIds()) === '["c1","c2","c3"]', await selectedIds())
check('b) shift-click did not start a trace', (await page.locator('text=References to').count()) === 0)

// c) shift-click Beta again removes it
await page.keyboard.down('Shift'); await page.mouse.click(b.x + b.width / 2, b.y + 12); await page.keyboard.up('Shift'); await page.waitForTimeout(300)
check('c) shift-click removes a selected card', JSON.stringify(await selectedIds()) === '["c1","c3"]', await selectedIds())
check('c) deselected card has no ring', (await ring('c2')) === 'none' || !(await ring('c2')).includes('rgba(23, 115, 235, 0.5)'), await ring('c2'))

// d) drag Alpha: Gamma follows, Beta stays
a = await box(node('c1')); g = await box(node('c3')); b = await box(node('c2'))
await page.mouse.move(a.x + a.width / 2, a.y + 12); await page.mouse.down(); await page.mouse.move(a.x + a.width / 2 + 80, a.y + 12 + 40, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(400)
const a2 = await box(node('c1')), g2 = await box(node('c3')), b2 = await box(node('c2'))
check('d) selected cards move together', Math.abs((a2.x - a.x) - (g2.x - g.x)) < 1 && Math.abs((a2.y - a.y) - (g2.y - g.y)) < 1 && a2.x - a.x > 50, { a: a2.x - a.x, g: g2.x - g.x })
check('d) unselected card stays put', Math.abs(b2.x - b.x) < 1 && Math.abs(b2.y - b.y) < 1)

// e) plain click on a header single-selects, and traces nothing
await page.mouse.click(b2.x + b2.width / 2, b2.y + 12); await page.waitForTimeout(300)
check('e) plain header click selects only that card', JSON.stringify(await selectedIds()) === '["c2"]', await selectedIds())
check('e) ...and starts no trace', (await page.locator('text=References to').count()) === 0)
await page.keyboard.press('Escape')

// f) cmd-click header neither traces nor compares
await page.mouse.click(empty.x, empty.y); await page.waitForTimeout(200)
await page.keyboard.down('ControlOrMeta'); await page.mouse.click(b2.x + b2.width / 2, b2.y + 12); await page.keyboard.up('ControlOrMeta'); await page.waitForTimeout(300)
check('f) cmd-click on a header selects the card', JSON.stringify(await selectedIds()) === '["c2"]', await selectedIds())
check('f) ...and starts no trace and no comparison', (await page.locator('text=References to').count()) === 0 && (await page.locator('[data-testid="compare-matrix"]').count()) === 0)
await page.keyboard.press('Escape'); await page.mouse.click(empty.x, empty.y); await page.waitForTimeout(200)

// g) box over Gamma + sticky, Backspace deletes both, undo restores
g = await box(node('c3')); const s = await box(node('s1'))
// Start on empty canvas just above Gamma (a press on a card would drag it)
// and finish inside the sticky, below Gamma's top edge, so both are clipped.
await page.mouse.move(g.x + 10, g.y - 15); await page.mouse.down(); await page.mouse.move(s.x + 10, g.y + 10, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(300)
check('g) box over card + sticky selects both', JSON.stringify(await selectedIds()) === '["c3","s1"]', await selectedIds())
await page.keyboard.press('Backspace'); await page.waitForTimeout(400)
const count = () => page.locator('.react-flow__node').count()
check('g) Backspace deletes the selection', (await count()) === 2, await count())
await page.keyboard.press('Meta+z'); await page.waitForTimeout(500)
check('g) undo restores them', (await count()) === 4, await count())

// h) navigation
const vp = () => page.evaluate(() => document.querySelector('.react-flow__viewport').style.transform)
const far = { x: cv.x + cv.width * 0.75, y: cv.y + cv.height * 0.85 } // empty canvas, clear of the minimap
let v0 = await vp()
await page.mouse.move(far.x, far.y); await page.mouse.down(); await page.mouse.move(far.x - 60, far.y - 40, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(200)
check('h) plain drag over empty canvas does not pan', v0 === await vp())
check('h) ...and selects nothing', (await selectedIds()).length === 0, await selectedIds())
await clipBoth('Shift')
check('h) Shift-drag still selects', JSON.stringify(await selectedIds()) === '["c1","c2"]', await selectedIds())
await page.mouse.click(far.x, far.y); await page.waitForTimeout(200)
check('h) click on empty canvas deselects', (await selectedIds()).length === 0)
const translate = (t) => t.match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/).slice(1).map(Number)
const scale = (t) => Number(t.match(/scale\(([\d.]+)\)/)[1])
v0 = await vp(); await page.mouse.move(far.x, far.y); await page.mouse.wheel(0, 200); await page.waitForTimeout(300)
let v1 = await vp()
check('h) scroll pans, no zoom', translate(v0)[1] !== translate(v1)[1] && scale(v0) === scale(v1), { v0, v1 })
// React Flow zooms on Cmd+scroll on macOS and Ctrl+scroll elsewhere
await page.keyboard.down('ControlOrMeta'); await page.mouse.wheel(0, -200); await page.keyboard.up('ControlOrMeta'); await page.waitForTimeout(300)
check('h) Cmd/Ctrl+scroll zooms', scale(await vp()) > scale(v1), { before: v1, after: await vp() })
v0 = await vp(); await page.keyboard.down('Space'); await page.mouse.move(far.x, far.y); await page.mouse.down(); await page.mouse.move(far.x - 80, far.y - 40, { steps: 6 }); await page.mouse.up(); await page.keyboard.up('Space'); await page.waitForTimeout(200)
check('h) Space+drag pans', v0 !== await vp())
v0 = await vp(); await page.mouse.move(far.x, far.y); await page.mouse.down({ button: 'right' }); await page.mouse.move(far.x - 80, far.y - 40, { steps: 6 }); await page.mouse.up({ button: 'right' }); await page.waitForTimeout(200)
check('h) right-drag pans', v0 !== await vp())
v0 = await vp(); await page.mouse.move(far.x, far.y); await page.mouse.down({ button: 'middle' }); await page.mouse.move(far.x - 80, far.y - 40, { steps: 6 }); await page.mouse.up({ button: 'middle' }); await page.waitForTimeout(200)
check('h) middle-drag pans', v0 !== await vp())

// i) the one-time notice: seeded as tour-seen, so it shows on this first load
const HINT = 'text=Moving around has changed'
check('i) navigation notice shown to a user past the tour', (await page.locator(HINT).count()) === 1)
await page.locator('[title="Got it"]').click(); await page.waitForTimeout(200)
check('i) notice dismissed', (await page.locator(HINT).count()) === 0)
await page.reload(); await page.waitForSelector(CANVAS); await page.waitForTimeout(1200)
check('i) notice stays away after reload', (await page.locator(HINT).count()) === 0)

// j) the selection toolbar
const TOOLBAR = '[data-testid="selection-toolbar"]'
const tb = (label) => page.locator(`${TOOLBAR} button:has-text("${label}")`)
// A plain header click selects the card; Escape then clears the selection.
a = await box(node('c1')); await page.mouse.click(a.x + a.width / 2, a.y + 12); await page.waitForTimeout(200)
check('j) toolbar shows for a single selected card', await page.locator(TOOLBAR).isVisible())
check('j) ...without Compare, which needs two content types', (await tb('Compare').count()) === 0)
await page.keyboard.press('Escape'); await page.waitForTimeout(200)
check('j) Escape clears the selection and the toolbar', (await page.locator(TOOLBAR).isVisible().catch(() => false)) === false)
await clipBoth()
check('j) toolbar appears for two selected cards', await page.locator(TOOLBAR).isVisible())
check('j) Compare offered for exactly two content types', (await tb('Compare').count()) === 1)
await tb('Compare').click(); await page.waitForTimeout(300)
check('j) Compare opens the comparison matrix', (await page.locator('[data-testid="compare-matrix"]').count()) === 1)
await page.mouse.click(far.x, far.y); await page.waitForTimeout(300)
check('j) a click on empty canvas leaves the comparison open', (await page.locator('[data-testid="compare-matrix"]').count()) === 1)
await page.keyboard.press('Escape'); await page.waitForTimeout(200)
check('j) ...and Escape closes it', (await page.locator('[data-testid="compare-matrix"]').count()) === 0)
await clipBoth()
const headerBg = (id) => page.evaluate((id) => getComputedStyle(document.querySelector(`.react-flow__node[data-id="${id}"] div.rounded-t-lg`)).backgroundColor, id)
await tb('Kind').click(); await page.waitForTimeout(150)
await page.locator(`${TOOLBAR} button:has-text("Assembly")`).click(); await page.waitForTimeout(300)
check('j) Kind recolours both selected cards', (await headerBg('c1')) === 'rgb(255, 200, 53)' && (await headerBg('c2')) === 'rgb(255, 200, 53)', [await headerBg('c1'), await headerBg('c2')])
await page.keyboard.press('Meta+z'); await page.waitForTimeout(300)
check('j) ...in one undo step', (await headerBg('c1')) === 'rgb(15, 16, 66)' && (await headerBg('c2')) === 'rgb(15, 16, 66)')
await clipBoth()
const before = await count()
await tb('Duplicate').click(); await page.waitForTimeout(400)
check('j) Duplicate copies both cards', (await count()) === before + 2, await count())
const copies = await page.evaluate(() => [...document.querySelectorAll('.react-flow__node.selected')].map((n) => n.textContent?.includes(' copy')))
check('j) ...and the copies are the new selection', copies.length === 2 && copies.every(Boolean), copies)
await tb('Delete').click(); await page.waitForTimeout(400)
check('j) Delete removes the selection (the two empty copies, no confirm needed)', (await count()) === before, await count())
check('j) toolbar gone once nothing is selected', (await page.locator(TOOLBAR).isVisible().catch(() => false)) === false)

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
