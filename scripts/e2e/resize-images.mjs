#!/usr/bin/env node
/**
 * End-to-end proof of resizing image cards.
 *
 * Two 400x300 PNGs are stored as image blobs; one node carries no width (as
 * every board saved before resizing does), one is seeded at 480. Then:
 *   a) an unselected image shows no handles; the saved-without-width one is
 *      320 wide and the seeded one 480, so old boards load at the default
 *   b) selecting an image shows two side handles and nothing else
 *   c) dragging the right handle widens the card and the picture keeps its
 *      aspect ratio; the height follows, nothing is stretched
 *   d) the width is clamped at the minimum and maximum
 *   e) undo returns the width in one step; redo reapplies it
 *   f) after a reload the width persists and the height still follows
 *   g) box-selecting both and dragging moves them together without resizing
 *   h) a sticky resize is still one undo step (the gesture bookkeeping is
 *      shared with images)
 *
 * Usage, against a PRODUCTION build (dev mode double-runs effects):
 *   npm run build && PORT=3123 npm run start &
 *   node scripts/e2e/resize-images.mjs            # defaults to http://localhost:3123
 *   node scripts/e2e/resize-images.mjs http://localhost:3000
 *
 * Needs Google Chrome installed (launched through playwright-core's `chrome`
 * channel) and APP_PASSWORD in .env.local. Exits non-zero on any failure.
 */
import { launch, openApp } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:3123'
const CANVAS = '[data-tour="canvas"]'
const IMAGE_NODE = '.react-flow__node-image'
const HANDLE = '.react-flow__resize-control'

const fails = []
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra !== undefined ? `  [${JSON.stringify(extra)}]` : ''}`)
  if (!cond) fails.push(name)
}

const browser = await launch()
const { page } = await openApp(browser, base)
page.on('pageerror', (e) => console.log('   pageerror', String(e.message ?? e).slice(0, 120)))

await page.evaluate(async () => {
  const id = 'rsz'
  const make = (fill) => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d'); x.fillStyle = fill; x.fillRect(0, 0, 400, 300); return c.toDataURL('image/png') }
  const blobs = { i1: make('#f8c'), i2: make('#8cf') }
  await new Promise((resolve, reject) => {
    const req = indexedDB.open('cm-workshop', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('images')
    req.onsuccess = () => { const tx = req.result.transaction('images', 'readwrite'); const s = tx.objectStore('images'); s.clear(); for (const [k, v] of Object.entries(blobs)) s.put(v, k); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error) }
    req.onerror = () => reject(req.error)
  })
  localStorage.clear()
  localStorage.setItem('cm-workshop-projects', JSON.stringify([{ id, name: 'Resize', updatedAt: 1 }]))
  localStorage.setItem(`cm-workshop-project-${id}`, JSON.stringify({ nodes: [
    { id: 'i1', type: 'image', position: { x: 0, y: 0 }, data: { label: 'old-save.png' } },
    { id: 'i2', type: 'image', position: { x: 0, y: 600 }, width: 480, data: { label: 'wide.png' } },
    { id: 's1', type: 'sticky', position: { x: 700, y: 600 }, width: 200, height: 200, data: { text: 'note', color: '#FFCEE0' } },
    { id: 'c1', type: 'contentType', position: { x: 1200, y: 0 }, data: { label: 'Anchor', fields: [] } },
  ], edges: [] }))
  localStorage.setItem('cm-workshop-current', id)
  localStorage.setItem('cm-workshop-tour-seen', '1')
  localStorage.setItem('cm-workshop-nav-hint-seen', '1')
  localStorage.setItem('cm-workshop-cards-hint-seen', '1')
})
await page.goto(base + '/'); await page.waitForSelector(CANVAS); await page.waitForTimeout(1500)

const zoom = () => page.evaluate(() => Number(document.querySelector('.react-flow__viewport').style.transform.match(/scale\(([\d.]+)\)/)[1]))
/** Board-space width and the picture's rendered aspect ratio of an image card. */
const card = (id) => page.evaluate((id) => {
  const n = document.querySelector(`.react-flow__node-image[data-id="${id}"]`)
  const z = Number(document.querySelector('.react-flow__viewport').style.transform.match(/scale\(([\d.]+)\)/)[1])
  const r = n.getBoundingClientRect(), img = n.querySelector('img').getBoundingClientRect()
  return { width: Math.round(r.width / z), imgRatio: Math.round((img.width / img.height) * 100) / 100, handles: n.querySelectorAll('.react-flow__resize-control').length, selected: n.classList.contains('selected') }
}, id)
const box = (sel) => page.locator(sel).first().boundingBox()
const cv = await box(CANVAS)
const empty = { x: cv.x + cv.width * 0.5, y: cv.y + cv.height * 0.5 }

// a)
let a = await card('i1'), b = await card('i2')
check('a) a board saved without a width loads at 320', a.width === 320, a)
check('a) a seeded width of 480 is honoured', b.width === 480, b)
check('a) no handles while nothing is selected', a.handles === 0 && b.handles === 0)
check('a) pictures keep their 4:3 ratio at both widths', a.imgRatio === 1.33 && b.imgRatio === 1.33, [a.imgRatio, b.imgRatio])

// b) select i1 by clicking its footer
let r = await box(`${IMAGE_NODE}[data-id="i1"]`)
await page.mouse.click(r.x + r.width / 2, r.y + r.height - 8); await page.waitForTimeout(300)
a = await card('i1')
check('b) selecting shows exactly two side handles', a.selected && a.handles === 2, a)
check('b) the other card has none', (await card('i2')).handles === 0)

// c) drag the right handle 120 screen px to the right
const z = await zoom()
const right = await box(`${IMAGE_NODE}[data-id="i1"] ${HANDLE}.right`)
await page.mouse.move(right.x + right.width / 2, right.y + right.height / 2); await page.mouse.down()
await page.mouse.move(right.x + right.width / 2 + 120, right.y + right.height / 2, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(300)
a = await card('i1')
const expected = Math.round(320 + 120 / z)
check(`c) the card widens by the drag (expected ~${expected})`, Math.abs(a.width - expected) <= 2, a)
check('c) the picture keeps its ratio, height follows', a.imgRatio === 1.33, a)
const widened = a.width

// d) clamps: drag far left, then far right
let left = await box(`${IMAGE_NODE}[data-id="i1"] ${HANDLE}.left`)
await page.mouse.move(left.x + left.width / 2, left.y + left.height / 2); await page.mouse.down()
await page.mouse.move(left.x + left.width / 2 + 2000, left.y + left.height / 2, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(300)
check('d) cannot go below the minimum width (160)', (await card('i1')).width === 160, await card('i1'))
const rr = await box(`${IMAGE_NODE}[data-id="i1"] ${HANDLE}.right`)
await page.mouse.move(rr.x + rr.width / 2, rr.y + rr.height / 2); await page.mouse.down()
await page.mouse.move(rr.x + rr.width / 2 + 3000, rr.y + rr.height / 2, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(300)
check('d) cannot go above the maximum width (1600)', (await card('i1')).width === 1600, await card('i1'))

// e) undo three gestures back to the widened size, then to 320; redo once
await page.keyboard.press('Meta+z'); await page.waitForTimeout(300)
check('e) undo returns the previous width (one step per gesture)', (await card('i1')).width === 160, await card('i1'))
await page.keyboard.press('Meta+z'); await page.waitForTimeout(300)
check(`e) another undo returns ${widened}`, (await card('i1')).width === widened, await card('i1'))
await page.keyboard.press('Meta+z'); await page.waitForTimeout(300)
check('e) a third returns the original 320', (await card('i1')).width === 320, await card('i1'))
await page.keyboard.press('Meta+Shift+z'); await page.waitForTimeout(300)
check(`e) redo reapplies ${widened}`, (await card('i1')).width === widened, await card('i1'))

// f) reload
await page.waitForTimeout(800); await page.reload(); await page.waitForSelector(CANVAS); await page.waitForTimeout(2000)
a = await card('i1')
check(`f) the width ${widened} persists across a reload`, a.width === widened, a)
check('f) and the height still follows the picture', a.imgRatio === 1.33, a)
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('cm-workshop-project-rsz')).nodes.find((n) => n.id === 'i1'))
check('f) only the width is stored, never a height', typeof stored.width === 'number' && stored.height === undefined, { width: stored.width, height: stored.height })

// g) box-select both images and drag: they move together, widths unchanged
const b1 = await box(`${IMAGE_NODE}[data-id="i1"]`), b2 = await box(`${IMAGE_NODE}[data-id="i2"]`)
await page.mouse.move(b1.x - 30, b1.y - 30); await page.mouse.down(); await page.mouse.move(b2.x + 40, b2.y + b2.height + 30, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(300)
check('g) both selected, each with its handles', (await card('i1')).selected && (await card('i2')).selected && (await card('i1')).handles === 2)
const before = [await box(`${IMAGE_NODE}[data-id="i1"]`), await box(`${IMAGE_NODE}[data-id="i2"]`)]
await page.mouse.move(before[0].x + before[0].width / 2, before[0].y + before[0].height - 8); await page.mouse.down()
await page.mouse.move(before[0].x + before[0].width / 2 + 90, before[0].y + before[0].height - 8 + 60, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(400)
const after = [await box(`${IMAGE_NODE}[data-id="i1"]`), await box(`${IMAGE_NODE}[data-id="i2"]`)]
check('g) dragging a selected card moves both', Math.abs((after[0].x - before[0].x) - (after[1].x - before[1].x)) < 1 && after[0].x - before[0].x > 60, after.map((r2, i) => r2.x - before[i].x))
check('g) and resizes neither', (await card('i1')).width === widened && (await card('i2')).width === 480, [(await card('i1')).width, (await card('i2')).width])

await page.mouse.click(empty.x, empty.y); await page.waitForTimeout(200)

// h) sticky: resize once, undo once
const stickySel = '.react-flow__node-sticky[data-id="s1"]'
const stickySize = () => page.evaluate((sel) => { const z = Number(document.querySelector('.react-flow__viewport').style.transform.match(/scale\(([\d.]+)\)/)[1]); const r = document.querySelector(sel).getBoundingClientRect(); return [Math.round(r.width / z), Math.round(r.height / z)] }, stickySel)
let sb = await box(stickySel)
await page.mouse.click(sb.x + sb.width / 2, sb.y + sb.height / 2); await page.waitForTimeout(300)
const corner = await box(`${stickySel} ${HANDLE}.bottom.right`)
await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2); await page.mouse.down()
await page.mouse.move(corner.x + corner.width / 2 + 80, corner.y + corner.height / 2 + 80, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(300)
const grown = await stickySize()
check('h) the sticky grew', grown[0] > 200 && grown[1] > 200, grown)
await page.keyboard.press('Meta+z'); await page.waitForTimeout(300)
check('h) one undo returns the sticky to 200 x 200', JSON.stringify(await stickySize()) === '[200,200]', await stickySize())

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
