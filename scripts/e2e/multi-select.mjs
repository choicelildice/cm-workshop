#!/usr/bin/env node
/**
 * End-to-end proof of multi-select on the board.
 *
 *   a) a Shift-drag box takes every card it touches, not only cards wholly
 *      inside it, and a selected card shows the blue ring
 *   b) Shift-click on a card header adds it to the selection without
 *      starting an incoming-reference trace
 *   c) Shift-click on a selected card removes it, and its ring goes
 *   d) dragging one selected card moves the whole selection; unselected
 *      cards stay put
 *   e) a plain header click still traces, f) Cmd-click still compares
 *   g) a box over a card and a sticky selects both, Backspace deletes them
 *      in one go, undo brings both back
 *   h) a plain drag on the pane still pans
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
})
await page.goto(base + '/'); await page.waitForSelector(CANVAS); await page.waitForTimeout(1200)
const box = async (sel) => page.locator(sel).first().boundingBox()
const node = (id) => `.react-flow__node[data-id="${id}"]`
const selectedIds = () => page.evaluate(() => [...document.querySelectorAll('.react-flow__node.selected')].map((n) => n.dataset.id).sort())
/** The card's own box-shadow; the selection ring is 2px of #1773eb at 50%. */
const ring = (id) => page.evaluate((id) => getComputedStyle(document.querySelector(`.react-flow__node[data-id="${id}"] > div`)).boxShadow, id)
const cv = await box(CANVAS)
const empty = { x: cv.x + cv.width * 0.5, y: cv.y + cv.height * 0.55 }

// a) partial box: clips Alpha's bottom-right and Beta's bottom-left only
let a = await box(node('c1')), b = await box(node('c2'))
await page.keyboard.down('Shift')
await page.mouse.move(a.x + a.width - 20, a.y + a.height - 20); await page.mouse.down()
await page.mouse.move(b.x + 20, b.y + b.height + 40, { steps: 10 }); await page.mouse.up()
await page.keyboard.up('Shift'); await page.waitForTimeout(300)
check('a) partial box takes the two cards it clips', JSON.stringify(await selectedIds()) === '["c1","c2"]', await selectedIds())
check('a) selected card shows a ring', (await ring('c1')).includes('rgba(23, 115, 235, 0.5)'), await ring('c1'))

// b) shift-click Gamma header adds it, no trace started
let g = await box(node('c3'))
await page.keyboard.down('Shift'); await page.mouse.click(g.x + g.width / 2, g.y + 12); await page.keyboard.up('Shift'); await page.waitForTimeout(300)
check('b) shift-click adds a third card', JSON.stringify(await selectedIds()) === '["c1","c2","c3"]', await selectedIds())
check('b) shift-click did not start a trace', (await page.locator('[title*="stop tracing"]').count()) === 0)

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

// e) plain click on a header still traces, and single-selects
await page.mouse.click(b2.x + b2.width / 2, b2.y + 12); await page.waitForTimeout(300)
check('e) plain header click still traces', (await page.locator('[title*="stop tracing"]').count()) === 1)
await page.keyboard.press('Escape')

// f) cmd-click header still compares
await page.mouse.click(empty.x, empty.y); await page.waitForTimeout(200)
await page.keyboard.down('Meta'); await page.mouse.click(b2.x + b2.width / 2, b2.y + 12); await page.keyboard.up('Meta'); await page.waitForTimeout(300)
check('f) cmd-click still compares', (await page.locator('[title*="Cmd-click another card to compare"]').count()) === 1)
await page.keyboard.press('Escape'); await page.mouse.click(empty.x, empty.y); await page.waitForTimeout(200)

// g) box over Gamma + sticky, Backspace deletes both, undo restores
g = await box(node('c3')); const s = await box(node('s1'))
await page.keyboard.down('Shift'); await page.mouse.move(g.x + 10, g.y + 10); await page.mouse.down(); await page.mouse.move(s.x + 10, s.y + 10, { steps: 8 }); await page.mouse.up(); await page.keyboard.up('Shift'); await page.waitForTimeout(300)
check('g) box over card + sticky selects both', JSON.stringify(await selectedIds()) === '["c3","s1"]', await selectedIds())
await page.keyboard.press('Backspace'); await page.waitForTimeout(400)
const count = () => page.locator('.react-flow__node').count()
check('g) Backspace deletes the selection', (await count()) === 2, await count())
await page.keyboard.press('Meta+z'); await page.waitForTimeout(500)
check('g) undo restores them', (await count()) === 4, await count())

// h) pan still works on plain drag
const vp0 = await page.evaluate(() => document.querySelector('.react-flow__viewport').style.transform)
await page.mouse.move(empty.x, empty.y); await page.mouse.down(); await page.mouse.move(empty.x - 100, empty.y - 50, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(200)
check('h) plain drag still pans', vp0 !== await page.evaluate(() => document.querySelector('.react-flow__viewport').style.transform))

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
