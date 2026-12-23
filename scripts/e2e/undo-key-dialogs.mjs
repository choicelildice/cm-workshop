#!/usr/bin/env node
/**
 * End-to-end proof that Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z leave the board alone
 * while a dialog covers it, with no field in the dialog focused.
 *
 *   a) with the export dialog open, Cmd/Ctrl+Z leaves the moved card and the
 *      stored board unchanged
 *   b) ...with the import dialog open
 *   c) ...with the share dialog open
 *   d) ...with the kinds dialog open
 *   e) with every dialog closed, Cmd/Ctrl+Z undoes the move, so the key
 *      presses above did reach the page; then, with the kinds dialog open,
 *      Shift+Cmd/Ctrl+Z does not redo the board behind it
 *   f) with every dialog closed, Shift+Cmd/Ctrl+Z redoes the move
 *
 * Usage, against a PRODUCTION build (dev mode double-runs effects):
 *   npm run build && PORT=3124 npm run start &
 *   node scripts/e2e/undo-key-dialogs.mjs     # defaults to http://localhost:3124
 *
 * Needs Google Chrome installed (launched through playwright-core's `chrome`
 * channel) and APP_PASSWORD in .env.local, or a server started with
 * ALLOW_NO_PASSWORD=1 and no code. Exits non-zero on any failure.
 */
import { launch, openApp } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:3124'
const CANVAS = '[data-tour="canvas"]'
const ID = 'undo-key-dialogs'
const browser = await launch()
const { page } = await openApp(browser, base)
page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 200)))
const fails = []
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra !== undefined ? `  [${JSON.stringify(extra)}]` : ''}`)
  if (!cond) fails.push(name)
}
await page.evaluate((id) => {
  localStorage.setItem('cm-workshop-projects', JSON.stringify([{ id, name: 'Undo key dialogs', updatedAt: 1 }]))
  localStorage.setItem(`cm-workshop-project-${id}`, JSON.stringify({ nodes: [
    { id: 'post', type: 'contentType', position: { x: 0, y: 0 }, data: { label: 'Post', fields: [] } },
    { id: 'page', type: 'contentType', position: { x: 500, y: 0 }, data: { label: 'Page', fields: [] } },
  ], edges: [] }))
  localStorage.setItem('cm-workshop-current', id)
  localStorage.setItem('cm-workshop-tour-seen', '1')
  localStorage.setItem('cm-workshop-nav-hint-seen', '1')
  localStorage.setItem('cm-workshop-cards-hint-seen', '1')
}, ID)
await page.goto(base + '/'); await page.waitForSelector(CANVAS); await page.waitForTimeout(1500)

const node = (id) => `.react-flow__node[data-id="${id}"]`
const at = async (id) => { const b = await page.locator(node(id)).boundingBox(); return { x: Math.round(b.x), y: Math.round(b.y) } }
const stored = () => page.evaluate((id) => localStorage.getItem(`cm-workshop-project-${id}`), ID)
const settle = () => page.waitForTimeout(700)
const backdrop = '.fixed.inset-0.z-50'

const start = await at('post')
const b = await page.locator(node('post')).boundingBox()
await page.mouse.move(b.x + b.width / 2, b.y + 12); await page.mouse.down()
await page.mouse.move(b.x + b.width / 2 + 140, b.y + 12 + 90, { steps: 10 }); await page.mouse.up(); await settle()
const moved = await at('post')
check('seed: the card moved', moved.x - start.x > 60, { start, moved })
await page.locator(CANVAS).click({ position: { x: 900, y: 650 } }); await page.waitForTimeout(150)

/**
 * Opens a dialog, moves focus off any field in it by clicking its heading,
 * presses `key`, then closes it from the backdrop. Returns what the board
 * looked like with the dialog still open.
 */
const keyBehind = async (open, heading, key) => {
  await open()
  await page.waitForSelector(`h2:has-text("${heading}")`, { timeout: 5000 })
  await page.locator(`h2:has-text("${heading}")`).click(); await page.waitForTimeout(100)
  const focus = await page.evaluate(() => document.activeElement?.tagName)
  await page.keyboard.press(key); await settle()
  const result = { pos: await at('post'), stored: await stored(), focus }
  const vp = page.viewportSize()
  await page.mouse.click(8, vp.height - 8); await page.waitForTimeout(300)
  result.closed = (await page.locator(backdrop).count()) === 0
  return result
}
const UNDO = 'ControlOrMeta+z', REDO = 'ControlOrMeta+Shift+z'
const dialogs = [
  ['a', 'export', () => page.locator('button[data-tour="export"]').click(), 'Export to Contentful'],
  ['b', 'import', () => page.locator('button[data-tour="import"]').click(), 'Import from Contentful'],
  ['c', 'share', async () => {
    await page.locator('button[data-tour="share"]').click(); await page.waitForTimeout(150)
    await page.locator('button:has-text("Generate share link")').click()
  }, 'Share this board'],
  ['d', 'kinds', () => page.locator('button[data-tour="kinds"]').click(), 'Content Type Kinds'],
]
for (const [letter, name, open, heading] of dialogs) {
  const before = await stored()
  const r = await keyBehind(open, heading, UNDO)
  check(`${letter}) ${name} dialog: no field has focus when the key is pressed`, !['INPUT', 'TEXTAREA', 'SELECT'].includes(r.focus), r.focus)
  check(`${letter}) ${name} dialog: Cmd/Ctrl+Z leaves the card where it was moved`, JSON.stringify(r.pos) === JSON.stringify(moved), { moved, now: r.pos })
  check(`${letter}) ${name} dialog: ...and the stored board unchanged`, r.stored === before)
  check(`${letter}) ${name} dialog: the backdrop closes it`, r.closed)
}

// e) redo behind a dialog
await page.locator(CANVAS).click({ position: { x: 900, y: 650 } }); await page.waitForTimeout(150)
await page.keyboard.press(UNDO); await settle()
const undone = await at('post')
check('e) with no dialog open, Cmd/Ctrl+Z undoes the move', JSON.stringify(undone) === JSON.stringify(start), { start, undone })
const eBefore = await stored()
const e = await keyBehind(dialogs[3][2], dialogs[3][3], REDO)
check('e) kinds dialog: Shift+Cmd/Ctrl+Z leaves the card where the undo put it', JSON.stringify(e.pos) === JSON.stringify(start), { start, now: e.pos })
check('e) ...and the stored board unchanged', e.stored === eBefore)

// f) the keys still reach the board with every dialog closed
await page.locator(CANVAS).click({ position: { x: 900, y: 650 } }); await page.waitForTimeout(150)
await page.keyboard.press(REDO); await settle()
check('f) with every dialog closed, Shift+Cmd/Ctrl+Z redoes the move', JSON.stringify(await at('post')) === JSON.stringify(moved), { moved, now: await at('post') })

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
