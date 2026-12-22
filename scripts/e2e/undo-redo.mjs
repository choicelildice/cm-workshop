#!/usr/bin/env node
/**
 * End-to-end proof of the Undo and Redo buttons in the board's bottom-left
 * controls, beside zoom.
 *
 *   a) both buttons sit in the board's controls with the zoom buttons, and
 *      both are disabled on a freshly opened board
 *   b) after a card is moved, Undo is enabled and Redo is not; Undo puts the
 *      card back, then Undo is disabled and Redo enabled
 *   c) Redo moves it again, then Redo is disabled
 *   d) the buttons and Cmd/Ctrl+Z share one history: a key undo enables the
 *      Redo button, the button redoes it, and Shift+Cmd/Ctrl+Z redoes after
 *      a button undo
 *   e) after the last step the stored board has the card where the buttons
 *      left it, and an undo all the way back stores the original position
 *   f) switching project and back leaves both buttons disabled, since
 *      history belongs to one board
 *   g) with the export dialog open, its backdrop covers the buttons: a click
 *      where Undo sits closes the dialog and leaves the board and its history
 *      as they were
 *   h) Clear Board, then the Undo button, brings the cleared board back, on
 *      screen and in storage
 *   i) with the sew dialog open, Undo is disabled and covered: a click where
 *      it sits cancels the dialog and leaves the board as it was
 *
 * Usage, against a PRODUCTION build (dev mode double-runs effects):
 *   npm run build && PORT=3124 npm run start &
 *   node scripts/e2e/undo-redo.mjs            # defaults to http://localhost:3124
 *
 * Needs Google Chrome installed (launched through playwright-core's `chrome`
 * channel) and APP_PASSWORD in .env.local, or a server started with
 * ALLOW_NO_PASSWORD=1 and no code. Exits non-zero on any failure.
 */
import { launch, openApp } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:3124'
const CANVAS = '[data-tour="canvas"]'
const ID = 'undo-redo'
const browser = await launch()
const { page } = await openApp(browser, base)
page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 200)))
const fails = []
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra !== undefined ? `  [${JSON.stringify(extra)}]` : ''}`)
  if (!cond) fails.push(name)
}
await page.evaluate((id) => {
  const f = (fid, name) => ({ id: fid, name, type: 'text', required: false, isArray: false })
  localStorage.setItem('cm-workshop-projects', JSON.stringify([{ id, name: 'Undo redo', updatedAt: 3 }, { id: 'other', name: 'Other board', updatedAt: 2 }, { id: 'sew-undo', name: 'Sew board', updatedAt: 1 }]))
  localStorage.setItem(`cm-workshop-project-${id}`, JSON.stringify({ nodes: [
    { id: 'post', type: 'contentType', position: { x: 0, y: 0 }, data: { label: 'Post', fields: [f('title', 'Title')] } },
    { id: 'page', type: 'contentType', position: { x: 500, y: 0 }, data: { label: 'Page', fields: [f('slug', 'Slug')] } },
  ], edges: [] }))
  localStorage.setItem('cm-workshop-project-other', JSON.stringify({ nodes: [
    { id: 'o1', type: 'contentType', position: { x: 0, y: 0 }, data: { label: 'Other', fields: [] } },
  ], edges: [] }))
  localStorage.setItem('cm-workshop-project-sew-undo', JSON.stringify({ nodes: [
    { id: 'i1', type: 'image', position: { x: 0, y: 0 }, data: { label: 'shot-1.png' } },
    { id: 'i2', type: 'image', position: { x: 0, y: 300 }, data: { label: 'shot-2.png' } },
  ], edges: [] }))
  localStorage.setItem('cm-workshop-current', id)
  localStorage.setItem('cm-workshop-tour-seen', '1')
  localStorage.setItem('cm-workshop-nav-hint-seen', '1')
  localStorage.setItem('cm-workshop-cards-hint-seen', '1')
}, ID)
// The sew board's pictures, written to IndexedDB the way the app stores them
await page.evaluate(async () => {
  const make = (fill) => {
    const c = document.createElement('canvas'); c.width = 400; c.height = 300
    const ctx = c.getContext('2d'); ctx.fillStyle = fill; ctx.fillRect(0, 0, 400, 300)
    return c.toDataURL('image/png')
  }
  await new Promise((resolve, reject) => {
    const req = indexedDB.open('cm-workshop', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('images')
    req.onsuccess = () => {
      const tx = req.result.transaction('images', 'readwrite')
      tx.objectStore('images').put(make('#f8c'), 'i1')
      tx.objectStore('images').put(make('#8cf'), 'i2')
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error)
    }
    req.onerror = () => reject(req.error)
  })
})
await page.goto(base + '/'); await page.waitForSelector(CANVAS); await page.waitForTimeout(1500)

const UNDO = '.react-flow__controls button[aria-label="Undo"]'
const REDO = '.react-flow__controls button[aria-label="Redo"]'
const enabled = async () => ({ undo: await page.locator(UNDO).isEnabled(), redo: await page.locator(REDO).isEnabled() })
const same = (a, b) => a.undo === b.undo && a.redo === b.redo
const node = (id) => `.react-flow__node[data-id="${id}"]`
const at = async (id) => { const b = await page.locator(node(id)).boundingBox(); return { x: Math.round(b.x), y: Math.round(b.y) } }
const storedPos = (id) => page.evaluate(({ key, id }) => JSON.parse(localStorage.getItem(key)).nodes.find((n) => n.id === id).position, { key: `cm-workshop-project-${ID}`, id })
const settle = () => page.waitForTimeout(700)
const stored = (key = ID) => page.evaluate((k) => localStorage.getItem(`cm-workshop-project-${k}`), key)
const drag = async (id, dx, dy) => {
  const b = await page.locator(node(id)).boundingBox()
  await page.mouse.move(b.x + b.width / 2, b.y + 12); await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2 + dx, b.y + 12 + dy, { steps: 10 }); await page.mouse.up(); await settle()
}
/** The centre of the Undo button, and whether a click there would reach it. */
const undoReach = async () => {
  const b = await page.locator(UNDO).boundingBox()
  const x = b.x + b.width / 2, y = b.y + b.height / 2
  const hit = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.react-flow__controls button[aria-label="Undo"]'), { x, y })
  return { x, y, hit }
}

// a) where the buttons are, and their starting state
const inControls = await page.evaluate(() => {
  const c = document.querySelector('.react-flow__controls')
  return !!c && !!c.querySelector('button[aria-label="Undo"]') && !!c.querySelector('button[aria-label="Redo"]') && !!c.querySelector('.react-flow__controls-zoomin')
})
check('a) Undo and Redo are in the board controls with the zoom buttons', inControls)
check('a) both are disabled on a freshly opened board', same(await enabled(), { undo: false, redo: false }), await enabled())

// b) move a card, then Undo
const start = await at('post')
const startStored = await storedPos('post')
const h = await page.locator(node('post')).boundingBox()
await page.mouse.move(h.x + h.width / 2, h.y + 12); await page.mouse.down()
await page.mouse.move(h.x + h.width / 2 + 120, h.y + 12 + 80, { steps: 10 }); await page.mouse.up(); await settle()
const moved = await at('post')
check('b) the card moved', moved.x - start.x > 60, { start, moved })
check('b) after the move, Undo is enabled and Redo is not', same(await enabled(), { undo: true, redo: false }), await enabled())
await page.locator(UNDO).click(); await settle()
check('b) Undo puts the card back', JSON.stringify(await at('post')) === JSON.stringify(start), { start, now: await at('post') })
check('b) ...then Undo is disabled and Redo enabled', same(await enabled(), { undo: false, redo: true }), await enabled())

// c) Redo
await page.locator(REDO).click(); await settle()
check('c) Redo moves it again', JSON.stringify(await at('post')) === JSON.stringify(moved), { moved, now: await at('post') })
check('c) ...then Redo is disabled', same(await enabled(), { undo: true, redo: false }), await enabled())

// d) one history for the buttons and the keyboard
await page.locator(CANVAS).click({ position: { x: 700, y: 600 } }); await page.waitForTimeout(150)
await page.keyboard.press('ControlOrMeta+z'); await settle()
check('d) Cmd/Ctrl+Z undoes the move', JSON.stringify(await at('post')) === JSON.stringify(start), await at('post'))
check('d) ...and the Redo button is enabled by it', same(await enabled(), { undo: false, redo: true }), await enabled())
await page.locator(REDO).click(); await settle()
check('d) the Redo button redoes the key undo', JSON.stringify(await at('post')) === JSON.stringify(moved), await at('post'))
await page.locator(UNDO).click(); await settle()
await page.locator(CANVAS).click({ position: { x: 700, y: 600 } }); await page.waitForTimeout(150)
await page.keyboard.press('ControlOrMeta+Shift+z'); await settle()
check('d) Shift+Cmd/Ctrl+Z redoes a button undo', JSON.stringify(await at('post')) === JSON.stringify(moved), await at('post'))
check('d) ...and the buttons follow it', same(await enabled(), { undo: true, redo: false }), await enabled())

// e) what is stored
const movedStored = await storedPos('post')
check('e) the stored board has the card where Redo left it', movedStored.x !== startStored.x || movedStored.y !== startStored.y, { startStored, movedStored })
await page.locator(UNDO).click(); await settle()
check('e) an undo back to the start stores the original position', JSON.stringify(await storedPos('post')) === JSON.stringify(startStored), { startStored, now: await storedPos('post') })

// f) history belongs to one board
await page.locator('button[title="Switch project"]').click(); await page.waitForTimeout(150)
await page.locator('button:has-text("Other board")').click(); await page.waitForTimeout(1500)
check('f) on another board both buttons are disabled', same(await enabled(), { undo: false, redo: false }), await enabled())
await page.locator('button[title="Switch project"]').click(); await page.waitForTimeout(150)
await page.locator('button:has-text("Undo redo")').click(); await page.waitForTimeout(1500)
check('f) back on the first board they are still disabled', same(await enabled(), { undo: false, redo: false }), await enabled())

// g) the export dialog covers the buttons
await drag('post', 100, 60)
const gPos = await at('post'), gStored = await stored()
check('g) a move enables Undo before the dialog opens', (await enabled()).undo)
await page.locator('button[data-tour="export"]').click(); await page.waitForTimeout(400)
const exportOpen = () => page.locator('.fixed.inset-0.z-50').count()
check('g) the export dialog is open', (await exportOpen()) > 0)
let reach = await undoReach()
check('g) a click where Undo sits does not reach it', !reach.hit)
await page.mouse.click(reach.x, reach.y); await settle()
check('g) ...it closes the dialog instead', (await exportOpen()) === 0)
check('g) ...and the card stays where it was moved', JSON.stringify(await at('post')) === JSON.stringify(gPos), { gPos, now: await at('post') })
check('g) ...the stored board is unchanged', (await stored()) === gStored)
check('g) ...and Undo is still available', (await enabled()).undo)

// h) Clear Board, then the Undo button
const hStored = JSON.parse(await stored())
await page.locator('button:has-text("Clear Board")').click(); await page.waitForTimeout(150)
await page.locator('button:has-text("Yes, clear")').click(); await settle()
check('h) Clear Board empties the board', (await page.locator('.react-flow__node').count()) === 0)
check('h) ...and the stored board', JSON.parse(await stored()).nodes.length === 0)
check('h) ...and leaves Undo enabled', (await enabled()).undo)
await page.locator(UNDO).click(); await settle()
const ids = async () => (await page.locator('.react-flow__node').evaluateAll((els) => els.map((e) => e.dataset.id))).sort()
check('h) the Undo button brings both cards back', JSON.stringify(await ids()) === JSON.stringify(['page', 'post']), await ids())
check('h) ...where they were', JSON.stringify(await at('post')) === JSON.stringify(gPos), { gPos, now: await at('post') })
const hAfter = JSON.parse(await stored())
const shape = (b) => JSON.stringify(b.nodes.map((n) => [n.id, n.position, n.data]).sort())
check('h) ...and the stored board is back as it was', shape(hAfter) === shape(hStored), { before: shape(hStored), after: shape(hAfter) })

// i) the sew dialog disables and covers the buttons
await page.locator('button[title="Switch project"]').click(); await page.waitForTimeout(150)
await page.locator('button:has-text("Sew board")').click(); await page.waitForTimeout(1500)
await drag('i1', 200, 0)
check('i) a move on the sew board enables Undo', (await enabled()).undo)
const iPos = await at('i1'), iStored = await stored('sew-undo')
const a = await page.locator(node('i1')).boundingBox(), c = await page.locator(node('i2')).boundingBox()
const left = Math.min(a.x, c.x), top = Math.min(a.y, c.y)
await page.mouse.move(left - 30, top - 30); await page.mouse.down()
await page.mouse.move(Math.max(a.x + a.width, c.x + c.width) + 30, Math.max(a.y + a.height, c.y + c.height) + 30, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(300)
const sewButton = page.locator('[data-testid="selection-toolbar"] button:has-text("Sew")')
if ((await sewButton.count()) === 1) {
  await sewButton.click(); await page.waitForTimeout(600)
  const dialog = '[data-testid="sew-dialog"]'
  check('i) the sew dialog is open', (await page.locator(dialog).count()) === 1)
  check('i) Undo and Redo are disabled', same(await enabled(), { undo: false, redo: false }), await enabled())
  reach = await undoReach()
  check('i) a click where Undo sits does not reach it', !reach.hit)
  await page.mouse.click(reach.x, reach.y); await settle()
  check('i) ...it cancels the dialog instead', (await page.locator(dialog).count()) === 0)
  check('i) ...the image stays where it was moved', JSON.stringify(await at('i1')) === JSON.stringify(iPos), { iPos, now: await at('i1') })
  check('i) ...both images are still on the board', (await page.locator('.react-flow__node-image').count()) === 2)
  check('i) ...the stored board is unchanged', (await stored('sew-undo')) === iStored)
  check('i) ...and Undo is available again', (await enabled()).undo)
} else {
  check('i) box-selecting both images offers Sew', false)
}

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
