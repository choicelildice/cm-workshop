#!/usr/bin/env node
/**
 * End-to-end proof of the Undo and Redo buttons pinned in the main bar,
 * between the project name and New content type. Their place at every width
 * is proved by toolbar-overflow.mjs.
 *
 *   a) both buttons are in the main bar and nowhere on the board; each
 *      tooltip names its shortcut for this platform; both are disabled on a
 *      freshly opened board
 *   b) after a card is moved, Undo is enabled and Redo is not; Undo puts the
 *      card back, then Undo is disabled and Redo enabled; Redo moves it again,
 *      then Redo is disabled
 *   c) a new action after an undo disables Redo
 *   d) the buttons and Cmd/Ctrl+Z share one history: a key undo enables the
 *      Redo button, the button redoes it, and Shift+Cmd/Ctrl+Z redoes after
 *      a button undo
 *   e) after the last step the stored board has the card where the buttons
 *      left it, and an undo all the way back stores the original position
 *   f) switching project and back leaves both buttons disabled, since
 *      history belongs to one board
 *   g) with the export or the import dialog open, its backdrop covers the
 *      buttons: a click where Undo sits closes the dialog, Cmd/Ctrl+Z with no
 *      field focused does nothing, and the board and its history are as they
 *      were
 *   h) Clear board in the Project menu, then the Undo button, brings the
 *      cleared board back, on screen and in storage
 *   i) a 30-frame drag changes the buttons' disabled state at most twice, so
 *      history is not reported on every frame
 *   j) with the sew dialog open, both buttons are disabled and covered: a
 *      click where Undo sits cancels the dialog, Cmd/Ctrl+Z does nothing, and
 *      the board is as it was
 *   k) a switch to another board while Redo is available disables both, and
 *      switching back does not bring the redo back
 *   l) after a click on Undo, cards box-selected on the board move with the
 *      arrow keys
 *   m) on a Mac the tooltips read "Undo ⌘Z" and "Redo ⇧⌘Z", and the
 *      buttons announce Meta+Z and Shift+Meta+Z as their shortcuts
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

const BAR = '[data-testid="main-bar"]'
const UNDO = `${BAR} button[aria-label="Undo"]`
const REDO = `${BAR} button[aria-label="Redo"]`
const enabled = async () => ({ undo: await page.locator(UNDO).isEnabled(), redo: await page.locator(REDO).isEnabled() })
const same = (a, b) => a.undo === b.undo && a.redo === b.redo
const node = (id) => `.react-flow__node[data-id="${id}"]`
const at = async (id) => { const b = await page.locator(node(id)).boundingBox(); return { x: Math.round(b.x), y: Math.round(b.y) } }
const storedPos = (id) => page.evaluate(({ key, id }) => JSON.parse(localStorage.getItem(key)).nodes.find((n) => n.id === id).position, { key: `cm-workshop-project-${ID}`, id })
const settle = () => page.waitForTimeout(700)
const stored = (key = ID) => page.evaluate((k) => localStorage.getItem(`cm-workshop-project-${k}`), key)
const drag = async (id, dx, dy, steps = 10) => {
  const b = await page.locator(node(id)).boundingBox()
  await page.mouse.move(b.x + b.width / 2, b.y + 12); await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2 + dx, b.y + 12 + dy, { steps }); await page.mouse.up(); await settle()
}
const toBoard = async () => { await page.locator(CANVAS).click({ position: { x: 700, y: 600 } }); await page.waitForTimeout(150) }
const switchTo = async (name) => {
  await page.locator('button[title="Switch project"]').click(); await page.waitForTimeout(150)
  await page.locator(`button:has-text("${name}")`).click(); await page.waitForTimeout(1500)
}
/** The centre of the Undo button, and whether a click there would reach it. */
const undoReach = async () => {
  const b = await page.locator(UNDO).boundingBox()
  const x = b.x + b.width / 2, y = b.y + b.height / 2
  const hit = await page.evaluate(({ x, y, UNDO }) => !!document.elementFromPoint(x, y)?.closest(UNDO), { x, y, UNDO })
  return { x, y, hit }
}
/** Cmd/Ctrl+Z with nothing focused, as after a click on a dialog's text. */
const undoKeyUnfocused = async () => {
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
  await page.keyboard.press('ControlOrMeta+z'); await settle()
}
const backdrop = '.fixed.inset-0.z-50'

// a) where the buttons are, what they say, and their starting state
const place = await page.evaluate(({ BAR }) => ({
  bar: document.querySelectorAll(`${BAR} button[aria-label="Undo"], ${BAR} button[aria-label="Redo"]`).length,
  board: document.querySelectorAll('.react-flow button[aria-label="Undo"], .react-flow button[aria-label="Redo"]').length,
}), { BAR })
check('a) Undo and Redo are in the main bar', place.bar === 2, place)
check('a) ...and not in the board controls', place.board === 0, place)
const tips = await page.evaluate(({ UNDO, REDO }) => {
  const mac = navigator.userAgent.includes('Mac')
  return { mac, undo: document.querySelector(UNDO).title, redo: document.querySelector(REDO).title }
}, { UNDO, REDO })
const keys = await page.evaluate(({ UNDO, REDO }) => [document.querySelector(UNDO).getAttribute('aria-keyshortcuts'), document.querySelector(REDO).getAttribute('aria-keyshortcuts')], { UNDO, REDO })
check('a) the buttons announce their shortcuts for this platform', JSON.stringify(keys) === JSON.stringify(tips.mac ? ['Meta+Z', 'Shift+Meta+Z'] : ['Control+Z', 'Control+Shift+Z']), keys)
check('a) the tooltips name the shortcuts for this platform', tips.undo === (tips.mac ? 'Undo ⌘Z' : 'Undo Ctrl+Z') && tips.redo === (tips.mac ? 'Redo ⇧⌘Z' : 'Redo Ctrl+Shift+Z'), tips)
check('a) both are disabled on a freshly opened board', same(await enabled(), { undo: false, redo: false }), await enabled())

// b) move a card, then Undo and Redo
const start = await at('post')
const startStored = await storedPos('post')
await drag('post', 120, 80)
const moved = await at('post')
check('b) the card moved', moved.x - start.x > 60, { start, moved })
check('b) after the move, Undo is enabled and Redo is not', same(await enabled(), { undo: true, redo: false }), await enabled())
await page.locator(UNDO).click(); await settle()
check('b) Undo puts the card back', JSON.stringify(await at('post')) === JSON.stringify(start), { start, now: await at('post') })
check('b) ...then Undo is disabled and Redo enabled', same(await enabled(), { undo: false, redo: true }), await enabled())
await page.locator(REDO).click(); await settle()
check('b) Redo moves it again', JSON.stringify(await at('post')) === JSON.stringify(moved), { moved, now: await at('post') })
check('b) ...then Redo is disabled', same(await enabled(), { undo: true, redo: false }), await enabled())

// c) a new action after an undo
await page.locator(UNDO).click(); await settle()
check('c) after an undo, Redo is enabled', (await enabled()).redo)
await drag('page', 60, 40)
check('c) a new move disables Redo', same(await enabled(), { undo: true, redo: false }), await enabled())
await page.locator(UNDO).click(); await settle()
check('c) undoing the new move empties Undo: the move it replaced cannot come back', same(await enabled(), { undo: false, redo: true }), await enabled())
// Both cards are at their start; one new move to work with below
await drag('post', 120, 80)
const moved2 = await at('post')

// d) one history for the buttons and the keyboard
await toBoard()
await page.keyboard.press('ControlOrMeta+z'); await settle()
check('d) Cmd/Ctrl+Z undoes the move', JSON.stringify(await at('post')) === JSON.stringify(start), await at('post'))
check('d) ...and the Redo button is enabled by it', (await enabled()).redo, await enabled())
await page.locator(REDO).click(); await settle()
check('d) the Redo button redoes the key undo', JSON.stringify(await at('post')) === JSON.stringify(moved2), await at('post'))
await page.locator(UNDO).click(); await settle()
await toBoard()
await page.keyboard.press('ControlOrMeta+Shift+z'); await settle()
check('d) Shift+Cmd/Ctrl+Z redoes a button undo', JSON.stringify(await at('post')) === JSON.stringify(moved2), await at('post'))
check('d) ...and the buttons follow it', same(await enabled(), { undo: true, redo: false }), await enabled())

// e) what is stored
const movedStored = await storedPos('post')
check('e) the stored board has the card where Redo left it', movedStored.x !== startStored.x || movedStored.y !== startStored.y, { startStored, movedStored })
await page.locator(UNDO).click(); await settle()
check('e) an undo of the move stores the original position', JSON.stringify(await storedPos('post')) === JSON.stringify(startStored), { startStored, now: await storedPos('post') })

// f) history belongs to one board
await switchTo('Other board')
check('f) on another board both buttons are disabled', same(await enabled(), { undo: false, redo: false }), await enabled())
await switchTo('Undo redo')
check('f) back on the first board they are still disabled', same(await enabled(), { undo: false, redo: false }), await enabled())

// g) the export and import dialogs cover the buttons and keep the key
await drag('post', 100, 60)
const gPos = await at('post')
for (const [name, tour] of [['export', 'export'], ['import', 'import']]) {
  const gStored = await stored()
  await page.locator(`${BAR} button[data-tour="${tour}"]`).click(); await page.waitForTimeout(400)
  check(`g) ${name}: the dialog is open with Undo enabled behind it`, (await page.locator(backdrop).count()) > 0 && (await enabled()).undo)
  await undoKeyUnfocused()
  check(`g) ${name}: Cmd/Ctrl+Z leaves the card where it was moved`, JSON.stringify(await at('post')) === JSON.stringify(gPos), { gPos, now: await at('post') })
  const reach = await undoReach()
  check(`g) ${name}: a click where Undo sits does not reach it`, !reach.hit)
  await page.mouse.click(reach.x, reach.y); await settle()
  check(`g) ${name}: ...it closes the dialog instead`, (await page.locator(backdrop).count()) === 0)
  check(`g) ${name}: ...the card stays where it was moved`, JSON.stringify(await at('post')) === JSON.stringify(gPos), { gPos, now: await at('post') })
  check(`g) ${name}: ...the stored board is unchanged`, (await stored()) === gStored)
  check(`g) ${name}: ...and Undo is still available`, (await enabled()).undo)
}

// h) Clear board, then the Undo button
const hStored = JSON.parse(await stored())
await page.locator('button[title="Switch project"]').click(); await page.waitForTimeout(150)
await page.locator('button:has-text("Clear board")').click(); await page.waitForTimeout(150)
await page.locator('[role="alertdialog"] button:has-text("Yes, clear")').click(); await settle()
check('h) Clear board empties the board', (await page.locator('.react-flow__node').count()) === 0)
check('h) ...and the stored board', JSON.parse(await stored()).nodes.length === 0)
check('h) ...and leaves Undo enabled', (await enabled()).undo)
await page.locator(UNDO).click(); await settle()
const ids = async () => (await page.locator('.react-flow__node').evaluateAll((els) => els.map((e) => e.dataset.id))).sort()
check('h) the Undo button brings both cards back', JSON.stringify(await ids()) === JSON.stringify(['page', 'post']), await ids())
check('h) ...where they were', JSON.stringify(await at('post')) === JSON.stringify(gPos), { gPos, now: await at('post') })
const hAfter = JSON.parse(await stored())
const shape = (b) => JSON.stringify(b.nodes.map((n) => [n.id, n.position, n.data]).sort())
check('h) ...and the stored board is back as it was', shape(hAfter) === shape(hStored), { before: shape(hStored), after: shape(hAfter) })

// i) no report on every frame: count changes to the buttons' disabled state over a long drag
await switchTo('Other board')
check('i) a fresh board starts with both disabled', same(await enabled(), { undo: false, redo: false }), await enabled())
await page.evaluate(({ UNDO, REDO }) => {
  window.__historyFlips = 0
  const observer = new MutationObserver((records) => { window.__historyFlips += records.length })
  for (const sel of [UNDO, REDO]) observer.observe(document.querySelector(sel), { attributes: true, attributeFilter: ['disabled'] })
}, { UNDO, REDO })
await drag('o1', 300, 150, 30)
const flips = await page.evaluate(() => window.__historyFlips)
check('i) a 30-frame drag changes the buttons at most twice', flips >= 1 && flips <= 2, flips)
check('i) ...and ends with Undo enabled', same(await enabled(), { undo: true, redo: false }), await enabled())

// j) the sew dialog disables and covers the buttons, and keeps the key
await switchTo('Sew board')
await drag('i1', 200, 0)
check('j) a move on the sew board enables Undo', (await enabled()).undo)
const jPos = await at('i1'), jStored = await stored('sew-undo')
const a = await page.locator(node('i1')).boundingBox(), c = await page.locator(node('i2')).boundingBox()
await page.mouse.move(Math.min(a.x, c.x) - 30, Math.min(a.y, c.y) - 30); await page.mouse.down()
await page.mouse.move(Math.max(a.x + a.width, c.x + c.width) + 30, Math.max(a.y + a.height, c.y + c.height) + 30, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(300)
const sewButton = page.locator('[data-testid="selection-toolbar"] button:has-text("Sew")')
if ((await sewButton.count()) === 1) {
  await sewButton.click(); await page.waitForTimeout(600)
  const dialog = '[data-testid="sew-dialog"]'
  check('j) the sew dialog is open', (await page.locator(dialog).count()) === 1)
  check('j) Undo and Redo are disabled', same(await enabled(), { undo: false, redo: false }), await enabled())
  await undoKeyUnfocused()
  check('j) Cmd/Ctrl+Z leaves the image where it was moved', JSON.stringify(await at('i1')) === JSON.stringify(jPos), { jPos, now: await at('i1') })
  const reach = await undoReach()
  check('j) a click where Undo sits does not reach it', !reach.hit)
  await page.mouse.click(reach.x, reach.y); await settle()
  check('j) ...it cancels the dialog instead', (await page.locator(dialog).count()) === 0)
  check('j) ...the image stays where it was moved', JSON.stringify(await at('i1')) === JSON.stringify(jPos), { jPos, now: await at('i1') })
  check('j) ...both images are still on the board', (await page.locator('.react-flow__node-image').count()) === 2)
  check('j) ...the stored board is unchanged', (await stored('sew-undo')) === jStored)
  check('j) ...and Undo is available again', (await enabled()).undo)
} else {
  check('j) box-selecting both images offers Sew', false)
}

// k) a board switch with Redo available
await switchTo('Undo redo')
await drag('post', 80, 50)
await page.locator(UNDO).click(); await settle()
check('k) after a move and an undo, Redo is available', same(await enabled(), { undo: false, redo: true }), await enabled())
await switchTo('Other board')
check('k) on another board both are disabled', same(await enabled(), { undo: false, redo: false }), await enabled())
await switchTo('Undo redo')
check('k) back on the first board Redo is not available again', same(await enabled(), { undo: false, redo: false }), await enabled())

// l) the arrow keys after a click on Undo
await drag('post', 80, 50)
await page.locator(UNDO).click(); await settle()
const focusAfterUndo = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName)
const p0 = await page.locator(node('post')).boundingBox(), q0 = await page.locator(node('page')).boundingBox()
const lowest = Math.max(p0.y + p0.height, q0.y + q0.height)
await page.mouse.move(Math.max(p0.x + p0.width, q0.x + q0.width) + 30, lowest + 30); await page.mouse.down()
await page.mouse.move(Math.min(p0.x, q0.x) - 30, Math.min(p0.y, q0.y) - 30, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(300)
const selected = await page.locator('.react-flow__node.selected').count()
check('l) a box drag after the Undo click selects both cards', selected === 2, selected)
const focusAfterBox = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName)
const before = { post: await at('post'), page: await at('page') }
await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await settle()
const after = { post: await at('post'), page: await at('page') }
check('l) ArrowRight moves both selected cards right', after.post.x > before.post.x && after.page.x > before.page.x && after.post.y === before.post.y, { before, after, focusAfterUndo, focusAfterBox })

// m) the Mac's shortcut text, in a context that reports a Mac
const MAC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const mac = await openApp(browser, base, { userAgent: MAC_UA })
const macTips = await mac.page.evaluate(({ UNDO, REDO }) => {
  const u = document.querySelector(UNDO), r = document.querySelector(REDO)
  return { undo: u?.title, redo: r?.title, undoKeys: u?.getAttribute('aria-keyshortcuts'), redoKeys: r?.getAttribute('aria-keyshortcuts') }
}, { UNDO, REDO })
check('m) on a Mac the tooltips read Undo ⌘Z and Redo ⇧⌘Z', macTips.undo === 'Undo ⌘Z' && macTips.redo === 'Redo ⇧⌘Z', macTips)
check('m) ...and the shortcuts announced are Meta+Z and Shift+Meta+Z', macTips.undoKeys === 'Meta+Z' && macTips.redoKeys === 'Shift+Meta+Z', macTips)

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
