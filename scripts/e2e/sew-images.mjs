#!/usr/bin/env node
/**
 * End-to-end proof of sewing screenshots into one image.
 *
 * Three 400x300 PNGs are made in the page and stored as image blobs, each
 * with a 40px band at the bottom that the next piece repeats at its top, the
 * way scrolling captures overlap. Then:
 *   a) box-selecting the three shows Sew in the selection toolbar
 *   b) Sew opens the dialog with three pieces and the edge-to-edge size, and
 *      Backspace or undo cannot change the board behind it; Escape closes it
 *   c) dragging piece 2 up by 40px shortens the result by 40
 *   d) Sew replaces the three nodes with one image of that size, selected
 *   e) the new blob is stored and the originals' blobs are still there
 *   f) undo brings the three pieces back with their pictures (the blob
 *      fallback: no live node to copy the image from)
 *   g) redo restores the sewn image
 *   h) after a reload the sewn image is still there and loads, and the
 *      originals' blobs are still kept: the sewn image records them
 *   i) Unsew from the toolbar puts the three pieces back where they were,
 *      with their pictures, and removes the sewn image; undo re-sews
 *   j) Unsew from the image card works too; after a reload with the pieces
 *      back, the sewn image's blob is the one cleaned up
 *   k) sewing a sewn image flattens: sew two, then sew that with the third,
 *      reload, unsew, and all three originals come back
 *   l) an original whose blob is gone comes back as an empty frame with a
 *      notice saying so, and the others are intact
 *
 * Usage, against a PRODUCTION build (dev mode double-runs effects):
 *   npm run build && PORT=3123 npm run start &
 *   node scripts/e2e/sew-images.mjs            # defaults to http://localhost:3123
 *   node scripts/e2e/sew-images.mjs http://localhost:3000
 *
 * Needs Google Chrome installed (launched through playwright-core's `chrome`
 * channel) and APP_PASSWORD in .env.local. Exits non-zero on any failure.
 * Timing relies on fixed sleeps around React state updates and the save
 * debounce (see lib.mjs).
 */
import { launch, openApp } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:3123'
const CANVAS = '[data-tour="canvas"]'
const TOOLBAR = '[data-testid="selection-toolbar"]'
const DIALOG = '[data-testid="sew-dialog"]'
const IMAGE_NODE = '.react-flow__node-image'

const fails = []
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra !== undefined ? `  [${JSON.stringify(extra)}]` : ''}`)
  if (!cond) fails.push(name)
}

const browser = await launch()
const { page } = await openApp(browser, base)
page.on('pageerror', (e) => console.log('   pageerror', String(e.message ?? e).slice(0, 120)))

// Seed: three image nodes stacked down the board, blobs written straight to
// IndexedDB the way the app stores them.
await page.evaluate(async () => {
  const id = 'sew'
  const make = (fill) => {
    const c = document.createElement('canvas'); c.width = 400; c.height = 300
    const ctx = c.getContext('2d')
    ctx.fillStyle = fill; ctx.fillRect(0, 0, 400, 300)
    ctx.fillStyle = '#222'; ctx.fillRect(0, 0, 400, 40)     // repeated band (top)
    ctx.fillStyle = '#222'; ctx.fillRect(0, 260, 400, 40)   // repeated band (bottom)
    return c.toDataURL('image/png')
  }
  const blobs = { i1: make('#f8c'), i2: make('#8cf'), i3: make('#cf8') }
  await new Promise((resolve, reject) => {
    const req = indexedDB.open('cm-workshop', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('images')
    req.onsuccess = () => {
      const tx = req.result.transaction('images', 'readwrite')
      const store = tx.objectStore('images')
      store.clear()
      for (const [k, v] of Object.entries(blobs)) store.put(v, k)
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error)
    }
    req.onerror = () => reject(req.error)
  })
  localStorage.clear()
  localStorage.setItem('cm-workshop-projects', JSON.stringify([{ id, name: 'Sew', updatedAt: 1 }]))
  localStorage.setItem(`cm-workshop-project-${id}`, JSON.stringify({ nodes: [
    { id: 'i1', type: 'image', position: { x: 0, y: 0 }, data: { label: 'shot-1.png' } },
    { id: 'i2', type: 'image', position: { x: 0, y: 300 }, data: { label: 'shot-2.png' } },
    { id: 'i3', type: 'image', position: { x: 0, y: 600 }, data: { label: 'shot-3.png' } },
    { id: 'c1', type: 'contentType', position: { x: 900, y: 0 }, data: { label: 'Anchor', fields: [] } },
  ], edges: [] }))
  localStorage.setItem('cm-workshop-current', id)
  localStorage.setItem('cm-workshop-tour-seen', '1')
  localStorage.setItem('cm-workshop-nav-hint-seen', '1')
  localStorage.setItem('cm-workshop-cards-hint-seen', '1')
})
await page.goto(base + '/'); await page.waitForSelector(CANVAS); await page.waitForTimeout(1500)

const box = (sel) => page.locator(sel).first().boundingBox()
const storedIds = () => page.evaluate(() => new Promise((resolve) => {
  const req = indexedDB.open('cm-workshop', 1)
  req.onsuccess = () => { const r = req.result.transaction('images').objectStore('images').getAllKeys(); r.onsuccess = () => resolve(r.result.sort()) }
}))
const imageNodes = () => page.evaluate(() => [...document.querySelectorAll('.react-flow__node-image')].map((n) => {
  const img = n.querySelector('img')
  return { id: n.dataset.id, label: n.textContent, w: img?.naturalWidth ?? 0, h: img?.naturalHeight ?? 0, selected: n.classList.contains('selected') }
}))

check('seed: three images load with their pictures', (await imageNodes()).every((n) => n.w === 400 && n.h === 300), await imageNodes())
const transforms = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.react-flow__node-image')].map((n) => [n.dataset.id, n.style.transform])))
const seedTransforms = await transforms()

// a) box-select the three images (start on empty canvas, left of them)
const first = await box(`${IMAGE_NODE}[data-id="i1"]`), last = await box(`${IMAGE_NODE}[data-id="i3"]`)
await page.mouse.move(first.x - 30, first.y - 30); await page.mouse.down()
await page.mouse.move(last.x + 30, last.y + last.height + 30, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(300)
check('a) three images selected', (await imageNodes()).filter((n) => n.selected).length === 3)
const sew = page.locator(`${TOOLBAR} button:has-text("Sew")`)
check('a) toolbar offers Sew', (await sew.count()) === 1)

// b) the dialog
await sew.click(); await page.waitForTimeout(600)
check('b) dialog opens with three pieces', (await page.locator(`${DIALOG} [data-testid^="sew-piece-"]`).count()) === 3)
const sizeText = () => page.locator('[data-testid="sew-size"]').textContent()
check('b) edge-to-edge size is 400 x 900', (await sizeText()).startsWith('400 × 900'), await sizeText())
await page.locator('[data-testid="sew-piece-1"]').focus(); await page.keyboard.press('Backspace'); await page.keyboard.press('Meta+z'); await page.waitForTimeout(300)
check('b) Backspace and undo do nothing to the board while the dialog is open', (await imageNodes()).length === 3, (await imageNodes()).length)
await page.keyboard.press('Escape'); await page.waitForTimeout(300)
check('b) Escape closes the dialog and changes nothing', (await page.locator(DIALOG).count()) === 0 && (await imageNodes()).length === 3)
// Reopen for the rest: Escape also cleared the selection, so select again
await page.mouse.move(first.x - 30, first.y - 30); await page.mouse.down()
await page.mouse.move(last.x + 30, last.y + last.height + 30, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(300)
await sew.click(); await page.waitForTimeout(600)
check('b) dialog reopens', (await page.locator(DIALOG).count()) === 1)

// c) drag piece 2 up by 40 common px (the preview is 360 wide: 0.9 scale)
const p2 = await box('[data-testid="sew-piece-1"]')
await page.mouse.move(p2.x + p2.width / 2, p2.y + 60); await page.mouse.down()
await page.mouse.move(p2.x + p2.width / 2, p2.y + 60 - 40 * 0.9, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(200)
check('c) 40px overlap shortens the result to 400 x 860', (await sizeText()).startsWith('400 × 860'), await sizeText())

// d) confirm
await page.locator(`${DIALOG} button:has-text("Sew")`).click(); await page.waitForTimeout(1200)
let nodes = await imageNodes()
check('d) one image remains', nodes.length === 1, nodes)
check('d) it is 400 x 860 and selected', nodes[0]?.w === 400 && nodes[0]?.h === 860 && nodes[0]?.selected, nodes[0])
check('d) it is labelled as sewn', /Sewn from 3 screenshots/.test(nodes[0]?.label ?? ''), nodes[0]?.label)
const sewnId = nodes[0]?.id
// The result appeared under the pointer; moving within it must show the hover buttons without leaving first
const fresh = await box(`${IMAGE_NODE}[data-id="${sewnId}"]`)
await page.mouse.move(fresh.x + fresh.width / 2, fresh.y + fresh.height / 2); await page.mouse.move(fresh.x + fresh.width / 2 + 5, fresh.y + fresh.height / 2 + 5); await page.waitForTimeout(200)
check('d) hovering the fresh result shows its Unsew and Remove buttons', (await page.locator(`${IMAGE_NODE}[data-id="${sewnId}"] [title^="Unsew into"]`).count()) === 1 && (await page.locator(`${IMAGE_NODE}[data-id="${sewnId}"] [title="Remove image"]`).count()) === 1)

// e) blobs
await page.waitForTimeout(800)
let ids = await storedIds()
check('e) the sewn blob is stored', ids.includes(sewnId), ids)
check('e) the originals\' blobs are kept while undo can reach them', ['i1', 'i2', 'i3'].every((k) => ids.includes(k)), ids)

// f) undo
await page.keyboard.press('Meta+z'); await page.waitForTimeout(1000)
nodes = await imageNodes()
check('f) undo brings the three pieces back', nodes.length === 3 && nodes.every((n) => ['i1', 'i2', 'i3'].includes(n.id)), nodes.map((n) => n.id))
check('f) ...with their pictures loaded from the stored blobs', nodes.every((n) => n.w === 400 && n.h === 300), nodes)

// g) redo
await page.keyboard.press('Meta+Shift+z'); await page.waitForTimeout(1000)
nodes = await imageNodes()
check('g) redo restores the sewn image', nodes.length === 1 && nodes[0].id === sewnId && nodes[0].h === 860, nodes)

// h) reload: persisted, loads, and the orphaned originals are cleaned up
await page.waitForTimeout(800)
await page.reload(); await page.waitForSelector(CANVAS); await page.waitForTimeout(2500)
nodes = await imageNodes()
check('h) after reload the sewn image is there and loads', nodes.length === 1 && nodes[0].id === sewnId && nodes[0].w === 400 && nodes[0].h === 860, nodes)
ids = await storedIds()
check('h) originals\' blobs are kept: the sewn image records them', ['i1', 'i2', 'i3', sewnId].every((k) => ids.includes(k)) && ids.length === 4, ids)

// i) unsew from the toolbar
let sewnBox = await box(`${IMAGE_NODE}[data-id="${sewnId}"]`)
await page.mouse.click(sewnBox.x + sewnBox.width / 2, sewnBox.y + 12); await page.waitForTimeout(300)
const unsew = page.locator(`${TOOLBAR} button:has-text("Unsew")`)
check('i) toolbar offers Unsew for a sewn image', (await unsew.count()) === 1)
await unsew.click(); await page.waitForTimeout(1200)
nodes = await imageNodes()
check('i) three pieces are back with their pictures', nodes.length === 3 && nodes.every((n) => ['i1', 'i2', 'i3'].includes(n.id) && n.w === 400 && n.h === 300), nodes)
check('i) ...at their original positions, selected', JSON.stringify(await transforms()) === JSON.stringify(seedTransforms) && nodes.every((n) => n.selected), await transforms())
await page.keyboard.press('Meta+z'); await page.waitForTimeout(1000)
nodes = await imageNodes()
check('i) undo re-sews', nodes.length === 1 && nodes[0].id === sewnId && nodes[0].h === 860, nodes)

// j) unsew from the card's own button, then reload
sewnBox = await box(`${IMAGE_NODE}[data-id="${sewnId}"]`)
await page.mouse.move(sewnBox.x + sewnBox.width / 2, sewnBox.y + sewnBox.height / 2); await page.waitForTimeout(200)
await page.locator(`${IMAGE_NODE}[data-id="${sewnId}"] [title^="Unsew into"]`).click({ force: true }); await page.waitForTimeout(1200)
nodes = await imageNodes()
check('j) the card\'s Unsew button puts the pieces back', nodes.length === 3 && nodes.every((n) => n.w === 400), nodes)
await page.waitForTimeout(800)
await page.reload(); await page.waitForSelector(CANVAS); await page.waitForTimeout(2500)
nodes = await imageNodes()
check('j) after reload the three pieces persist and load', nodes.length === 3 && nodes.every((n) => n.w === 400 && n.h === 300), nodes)
ids = await storedIds()
check('j) the sewn image\'s blob is cleaned up once nothing refers to it', JSON.stringify(ids) === JSON.stringify(['i1', 'i2', 'i3']), ids)

// k) nested: sew i1+i2, then that with i3, reload, unsew
const selectBoxes = async (idsToSelect) => {
  const boxes = await Promise.all(idsToSelect.map((id) => box(`${IMAGE_NODE}[data-id="${id}"]`)))
  const top = Math.min(...boxes.map((b) => b.y)), bottom = Math.max(...boxes.map((b) => b.y + b.height)), left = Math.min(...boxes.map((b) => b.x))
  await page.mouse.move(left - 30, top - 30); await page.mouse.down(); await page.mouse.move(left + 30, bottom + 30, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(300)
}
const sewSelection = async () => { await page.locator(`${TOOLBAR} button:has-text("Sew")`).click(); await page.waitForTimeout(600); await page.locator(`${DIALOG} button:has-text("Sew")`).click(); await page.waitForTimeout(1200) }
await selectBoxes(['i1', 'i2']); await sewSelection()
nodes = await imageNodes()
const inner = nodes.find((n) => n.id !== 'i3')
check('k) first sew: a sewn image and i3 remain', nodes.length === 2 && !!inner, nodes.map((n) => n.id))
await selectBoxes([inner.id, 'i3']); await sewSelection()
nodes = await imageNodes()
check('k) second sew: one image, 400 x 900 (600 + 300, no nudge)', nodes.length === 1 && nodes[0].h === 900, nodes)
const outer = nodes[0].id
await page.waitForTimeout(800); await page.reload(); await page.waitForSelector(CANVAS); await page.waitForTimeout(2500)
ids = await storedIds()
check('k) after reload the three original blobs are still kept (the inner sewn image\'s is not)', ['i1', 'i2', 'i3', outer].every((k) => ids.includes(k)) && !ids.includes(inner.id), ids)
sewnBox = await box(`${IMAGE_NODE}[data-id="${outer}"]`)
await page.mouse.click(sewnBox.x + sewnBox.width / 2, sewnBox.y + 12); await page.waitForTimeout(300)
await page.locator(`${TOOLBAR} button:has-text("Unsew")`).click(); await page.waitForTimeout(1200)
nodes = await imageNodes()
check('k) unsew returns all three originals, not the inner sewn image', nodes.length === 3 && ['i1', 'i2', 'i3'].every((k) => nodes.some((n) => n.id === k && n.w === 400 && n.h === 300)), nodes)

// l) a lost original: remove i2's blob by hand, sew all three, unsew
await page.evaluate(() => new Promise((resolve) => { const req = indexedDB.open('cm-workshop', 1); req.onsuccess = () => { const tx = req.result.transaction('images', 'readwrite'); tx.objectStore('images').delete('i2'); tx.oncomplete = resolve } }))
await selectBoxes(['i1', 'i2', 'i3']); await sewSelection()
nodes = await imageNodes()
check('l) sewn again', nodes.length === 1, nodes.map((n) => n.id))
sewnBox = await box(`${IMAGE_NODE}[data-id="${nodes[0].id}"]`)
await page.mouse.click(sewnBox.x + sewnBox.width / 2, sewnBox.y + 12); await page.waitForTimeout(300)
await page.locator(`${TOOLBAR} button:has-text("Unsew")`).click(); await page.waitForTimeout(1200)
nodes = await imageNodes()
check('l) three come back, one as an empty frame', nodes.length === 3 && nodes.filter((n) => n.w === 400).length === 2 && nodes.some((n) => n.id === 'i2' && n.w === 0), nodes)
const noticeText = await page.locator('[data-testid="board-notice"]').textContent().catch(() => '')
check('l) a notice says one original could not be found', /1 of the 3 original screenshots could not be found/.test(noticeText ?? ''), noticeText)

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
