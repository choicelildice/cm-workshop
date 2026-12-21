#!/usr/bin/env node
/**
 * End-to-end proof that box-selected cards stay live: no selection rectangle
 * is left over them, so every press reaches the cards themselves.
 *
 * Alpha and Beta are box-selected each time, Gamma never is. Then:
 *   a) the box takes both and leaves no selection rectangle on the board
 *   b) dragging one moves both by the same amount; Gamma stays put
 *   c) double-clicking a field on a box-selected card opens its editor
 *   d) a header hover icon appears and responds: Rename opens the title input
 *   e) arrow keys nudge both, 5px a press and 20px with Shift; Gamma stays
 *      put; one Cmd+Z undoes the whole burst, and a burst nudged from a
 *      focused card is one undo step too; with a comparison open, arrow keys
 *      leave the cards alone
 *   f) Backspace deletes both and leaves Gamma
 *
 * Usage, against a PRODUCTION build (dev mode double-runs effects):
 *   npm run build && PORT=3124 npm run start &
 *   node scripts/e2e/box-selection-live.mjs http://localhost:3124
 *
 * Needs Google Chrome; logs in with APP_PASSWORD when the server asks (see
 * lib.mjs). Exits non-zero on any failure.
 */
import { launch, openApp } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:3123'
const CANVAS = '[data-tour="canvas"]'
const fails = []
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra !== undefined ? `  [${JSON.stringify(extra)}]` : ''}`)
  if (!cond) fails.push(name)
}

const browser = await launch()
const { page } = await openApp(browser, base)
page.on('pageerror', (e) => console.log('   pageerror', String(e.message ?? e).slice(0, 120)))

await page.evaluate(() => {
  let n = 0
  const fields = (...names) => names.map((name) => ({ id: 'f' + (++n), name, type: 'text', required: false, isArray: false }))
  localStorage.clear()
  localStorage.setItem('cm-workshop-projects', JSON.stringify([{ id: 'live', name: 'Live', updatedAt: 1 }]))
  localStorage.setItem('cm-workshop-project-live', JSON.stringify({ nodes: [
    { id: 'alpha', type: 'contentType', position: { x: 0, y: 0 }, data: { label: 'Alpha', fields: fields('Title', 'Summary') } },
    { id: 'beta', type: 'contentType', position: { x: 400, y: 0 }, data: { label: 'Beta', fields: fields('Name', 'Slug') } },
    { id: 'gamma', type: 'contentType', position: { x: 0, y: 500 }, data: { label: 'Gamma', fields: fields('Body') } },
  ], edges: [] }))
  localStorage.setItem('cm-workshop-current', 'live')
  localStorage.setItem('cm-workshop-tour-seen', '1')
  localStorage.setItem('cm-workshop-nav-hint-seen', '1')
  localStorage.setItem('cm-workshop-cards-hint-seen', '1')
})
await page.goto(base + '/'); await page.waitForSelector(CANVAS); await page.waitForTimeout(1500)

const node = (id) => `.react-flow__node[data-id="${id}"]`
const box = (sel) => page.locator(sel).first().boundingBox()
const selected = () => page.evaluate(() => [...document.querySelectorAll('.react-flow__node.selected')].map((n) => n.dataset.id).sort())
const rectCount = () => page.locator('.react-flow__nodesselection').count()
/** Flow positions from each node's transform, so screen zoom does not matter. */
const positions = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.react-flow__node')].map((n) => {
  const m = n.style.transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)/)
  return [n.dataset.id, m ? { x: Number(m[1]), y: Number(m[2]) } : null]
})))
const clear = async () => { const c = await box(CANVAS); await page.mouse.click(c.x + c.width - 60, c.y + c.height - 60); await page.waitForTimeout(200) }
const boxSelect = async () => {
  await clear()
  const a = await box(node('alpha')), b = await box(node('beta'))
  await page.mouse.move(a.x - 30, a.y - 30); await page.mouse.down()
  await page.mouse.move(b.x + b.width + 30, Math.max(a.y + a.height, b.y + b.height) + 20, { steps: 10 }); await page.mouse.up()
  await page.waitForTimeout(400)
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const headerOf = async (id) => { const h = await box(`${node(id)} div.rounded-t-lg`); return { x: h.x + h.width / 2, y: h.y + h.height / 2 } }

// a)
await boxSelect()
check('a) the box takes both cards', JSON.stringify(await selected()) === '["alpha","beta"]', await selected())
check('a) no selection rectangle is left on the board', (await rectCount()) === 0, await rectCount())

// b)
let before = await positions()
const ha = await headerOf('alpha')
await page.mouse.move(ha.x, ha.y); await page.mouse.down()
await page.mouse.move(ha.x + 120, ha.y + 80, { steps: 12 }); await page.mouse.up(); await page.waitForTimeout(400)
let after = await positions()
const dAlpha = { x: after.alpha.x - before.alpha.x, y: after.alpha.y - before.alpha.y }
const dBeta = { x: after.beta.x - before.beta.x, y: after.beta.y - before.beta.y }
check('b) dragging one box-selected card moves both by the same amount', dAlpha.x > 50 && dAlpha.y > 30 && Math.abs(dAlpha.x - dBeta.x) < 1 && Math.abs(dAlpha.y - dBeta.y) < 1, { dAlpha, dBeta })
check('b) the unselected card stays put', JSON.stringify(after.gamma) === JSON.stringify(before.gamma), { before: before.gamma, after: after.gamma })

// c)
await boxSelect()
const slug = await box(`${node('beta')} :text("Slug")`)
await page.mouse.dblclick(slug.x + slug.width / 2, slug.y + slug.height / 2); await page.waitForTimeout(300)
check('c) double-clicking a field on a box-selected card opens its editor', (await page.locator(`${node('beta')} input`).count()) >= 1)
await page.keyboard.press('Escape'); await page.waitForTimeout(200)

// d)
await boxSelect()
const hb = await headerOf('alpha')
await page.mouse.move(hb.x, hb.y); await page.waitForTimeout(250)
const rename = page.locator(`${node('alpha')} [title="Rename content type"]`)
const shown = await rename.count()
if (shown) { await rename.click(); await page.waitForTimeout(250) }
check('d) hovering a box-selected header shows its icons', shown === 1, shown)
check('d) ...and Rename opens the title input', (await page.locator(`${node('alpha')} input`).count()) >= 1)
await page.keyboard.press('Escape'); await page.waitForTimeout(200)

// e)
await boxSelect()
before = await positions()
for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
await page.keyboard.press('Shift+ArrowDown'); await page.waitForTimeout(300)
after = await positions()
const moved = (id) => ({ x: after[id].x - before[id].x, y: after[id].y - before[id].y })
check('e) arrow keys nudge both box-selected cards: 3 x 5px right, 20px down with Shift', ['alpha', 'beta'].every((id) => moved(id).x === 15 && moved(id).y === 20), { alpha: moved('alpha'), beta: moved('beta') })
check('e) the unselected card stays put', moved('gamma').x === 0 && moved('gamma').y === 0, moved('gamma'))
await page.waitForTimeout(600)
await page.keyboard.press('ControlOrMeta+z'); await page.waitForTimeout(400)
let undone = await positions()
check('e) one Cmd+Z undoes the whole burst of nudges', ['alpha', 'beta'].every((id) => same(undone[id], before[id])), { before: { alpha: before.alpha, beta: before.beta }, undone: { alpha: undone.alpha, beta: undone.beta } })

// A plain click on a text field's row selects its card and focuses it; React Flow then nudges
await clear()
const body = await box(`${node('gamma')} :text("Body")`)
await page.mouse.click(body.x + body.width / 2, body.y + body.height / 2); await page.waitForTimeout(300)
before = await positions()
await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(300)
after = await positions()
check('e) a focused card nudges with the arrow keys', after.gamma.x - before.gamma.x === -10, { before: before.gamma, after: after.gamma })
await page.waitForTimeout(600)
await page.keyboard.press('ControlOrMeta+z'); await page.waitForTimeout(400)
undone = await positions()
check('e) ...and one Cmd+Z undoes that burst too', same(undone.gamma, before.gamma), { before: before.gamma, undone: undone.gamma })

await boxSelect()
await page.locator('[data-testid="selection-toolbar"] button:has-text("Compare")').click(); await page.waitForTimeout(400)
// A click on the panel's own background leaves the keyboard with the page
const cv = await box(CANVAS)
await page.mouse.click(cv.x + 30, cv.y + cv.height - 26); await page.waitForTimeout(200)
before = await positions()
await page.keyboard.press('ArrowRight'); await page.waitForTimeout(300)
after = await positions()
const stillOpen = (await page.locator('[data-testid="compare-matrix"]').count()) === 1
check('e) with a comparison open, arrow keys leave the cards alone', stillOpen && ['alpha', 'beta'].every((id) => same(after[id], before[id])), { stillOpen, before: before.alpha, after: after.alpha })
await page.keyboard.press('Escape'); await page.waitForTimeout(200)

// f)
await boxSelect()
await page.keyboard.press('Backspace'); await page.waitForTimeout(300)
const confirm = page.locator('button:has-text("Delete")').last()
if (await confirm.count()) { await confirm.click(); await page.waitForTimeout(300) }
const left = await page.evaluate(() => [...document.querySelectorAll('.react-flow__node')].map((n) => n.dataset.id).sort())
check('f) Backspace deletes both box-selected cards and leaves the other', JSON.stringify(left) === '["gamma"]', left)

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
