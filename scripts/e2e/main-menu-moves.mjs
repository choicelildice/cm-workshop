#!/usr/bin/env node
/**
 * End-to-end proof of the first main-menu moves: Clear board lives in the
 * Project menu, and Help is the ? at the right edge.
 *
 *   a) Clear Board is gone from the bar and Clear board… is in the Project
 *      menu
 *   b) Cancel leaves the board, and the stored board, intact
 *   c) Yes, clear empties the board; one undo brings back every card, sticky
 *      and arrow, and the stored board equals the one before the clear; a
 *      reload then shows the whole board, saving not paused
 *   d) Delete project is a separate button with its own confirm, and opening
 *      it closes the clear confirm (only one question at a time); a clear
 *      confirm never survives the menu closing, whether by its button, Esc
 *      or a click outside, so one click on the reopened menu clears nothing
 *   f) switching project with the clear confirm open leaves nothing armed:
 *      one click where Yes, clear was leaves the newly opened board alone
 *   g) Clear board… on an empty board empties nothing more, raises no
 *      banner, and undo leaves it empty
 *   e) the ? at the right edge of the bar opens the tour
 *
 * Usage, against a PRODUCTION build (dev mode double-runs effects):
 *   npm run build && PORT=3124 npm run start &
 *   node scripts/e2e/main-menu-moves.mjs            # defaults to http://localhost:3124
 *
 * Needs Google Chrome installed (launched through playwright-core's `chrome`
 * channel) and APP_PASSWORD in .env.local, or a server started with
 * ALLOW_NO_PASSWORD=1 and no code. Exits non-zero on any failure.
 */
import { launch, openApp } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:3124'
const CANVAS = '[data-tour="canvas"]'
const ID = 'menu-moves'
const browser = await launch()
const { page } = await openApp(browser, base)
page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 200)))
const fails = []
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra !== undefined ? `  [${JSON.stringify(extra)}]` : ''}`)
  if (!cond) fails.push(name)
}
await page.evaluate((id) => {
  const f = (fid, name, type = 'text') => ({ id: fid, name, type, required: false, isArray: false })
  localStorage.setItem('cm-workshop-projects', JSON.stringify([{ id, name: 'Menu moves', updatedAt: 3 }, { id: 'other', name: 'Other board', updatedAt: 2 }, { id: 'empty', name: 'Empty board', updatedAt: 1 }]))
  localStorage.setItem('cm-workshop-project-other', JSON.stringify({ nodes: [
    { id: 'o1', type: 'contentType', position: { x: 0, y: 0 }, data: { label: 'Other type', fields: [f('t', 'Title')] } },
    { id: 'o2', type: 'sticky', position: { x: 400, y: 0 }, width: 200, height: 150, data: { text: 'other note', color: '#FFCEE0' } },
  ], edges: [] }))
  localStorage.setItem('cm-workshop-project-empty', JSON.stringify({ nodes: [], edges: [] }))
  localStorage.setItem(`cm-workshop-project-${id}`, JSON.stringify({ nodes: [
    { id: 'post', type: 'contentType', position: { x: 0, y: 0 }, data: { label: 'Post', fields: [f('title', 'Title'), f('author', 'Author', 'reference')] } },
    { id: 'person', type: 'contentType', position: { x: 400, y: 0 }, data: { label: 'Person', fields: [f('name', 'Name')] } },
    { id: 's1', type: 'sticky', position: { x: 0, y: 400 }, width: 200, height: 150, data: { text: 'keep me', color: '#FFCEE0' } },
  ], edges: [{ id: 'e1', source: 'post', target: 'person', sourceHandle: 'field-author', style: { stroke: '#0891B2', strokeWidth: 2 } }] }))
  localStorage.setItem('cm-workshop-current', id)
  localStorage.setItem('cm-workshop-tour-seen', '1')
  localStorage.setItem('cm-workshop-nav-hint-seen', '1')
  localStorage.setItem('cm-workshop-cards-hint-seen', '1')
}, ID)
await page.goto(base + '/'); await page.waitForSelector(CANVAS); await page.waitForTimeout(1500)

const stored = (id = ID) => page.evaluate((id) => JSON.parse(localStorage.getItem(`cm-workshop-project-${id}`)), id)
const counts = () => page.evaluate(() => ({ nodes: document.querySelectorAll('.react-flow__node').length, edges: document.querySelectorAll('.react-flow__edge').length }))
/** Paths at which two stored boards differ, for a failing check's report. */
const diff = (x, y, at = '') => {
  if (JSON.stringify(x) === JSON.stringify(y)) return []
  if (typeof x !== 'object' || typeof y !== 'object' || x === null || y === null) return [`${at}: ${JSON.stringify(x)} -> ${JSON.stringify(y)}`]
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].flatMap((k) => diff(x[k], y[k], `${at}.${Array.isArray(x) ? (x[k]?.id ?? k) : k}`))
}
const BAR = '[data-testid="main-bar"]'
const projectMenu = page.locator('button[title="Switch project"]')
const menuButton = (label) => page.locator(`button:has-text("${label}")`)
const openMenu = async () => { await projectMenu.click(); await page.waitForTimeout(200) }
// The first open stores React Flow's measured card sizes; the baseline is
// the board as stored after that.
const baseline = await stored()
const full = await counts()

// a) where Clear board lives
check('a) the board starts with three items and one arrow', full.nodes === 3 && full.edges === 1, full)
check('a) the bar has no Clear Board button', (await page.locator(`${BAR} button:has-text("Clear Board")`).count()) === 0)
await openMenu()
check('a) the Project menu offers Clear board…', (await menuButton('Clear board').count()) === 1)

// b) Cancel
await menuButton('Clear board').click(); await page.waitForTimeout(150)
check('b) Clear board… asks first', (await menuButton('Yes, clear').count()) === 1)
await page.locator('[role="alertdialog"] button:has-text("Cancel")').click(); await page.waitForTimeout(700)
check('b) Cancel leaves every item on the board', JSON.stringify(await counts()) === JSON.stringify(full), await counts())
check('b) ...and the stored board unchanged', diff(baseline, await stored()).length === 0, diff(baseline, await stored()))
check('b) ...and the menu stays open, with Clear board… back', (await menuButton('Clear board').count()) === 1 && (await menuButton('Yes, clear').count()) === 0)

// d) Delete project is its own button and its own question
await menuButton('Clear board').click(); await page.waitForTimeout(150)
await menuButton('Delete project').click(); await page.waitForTimeout(150)
check('d) Delete project asks its own question', (await page.locator('[role="alertdialog"]:has-text("Delete “Menu moves”?")').count()) === 1)
check('d) ...and the clear question is gone', (await menuButton('Yes, clear').count()) === 0 && (await page.locator('[role="alertdialog"]').count()) === 1)
await page.locator('[role="alertdialog"] button:has-text("Cancel")').click(); await page.waitForTimeout(300)
check('d) Cancel keeps the project', (await page.evaluate((id) => JSON.parse(localStorage.getItem('cm-workshop-projects')).some((p) => p.id === id), ID)) && (await counts()).nodes === 3)

// d) closing the menu disarms the clear confirm, however it closes
const closers = {
  'the project button': () => projectMenu.click(),
  'Esc': () => page.keyboard.press('Escape'),
  'a click outside': () => page.locator(CANVAS).click({ position: { x: 600, y: 500 } }),
}
for (const [how, close] of Object.entries(closers)) {
  await menuButton('Clear board').click(); await page.waitForTimeout(150)
  const armed = await menuButton('Yes, clear').boundingBox()
  await close(); await page.waitForTimeout(200)
  check(`d) ${how} closes the menu with the clear confirm open`, (await menuButton('New project').count()) === 0)
  await openMenu()
  check(`d) ...and reopened after ${how}, it asks nothing`, (await menuButton('Yes, clear').count()) === 0 && (await menuButton('Clear board').count()) === 1)
  await page.mouse.click(armed.x + armed.width / 2, armed.y + armed.height / 2); await page.waitForTimeout(500)
  check(`d) ...and one click where Yes, clear was leaves the board (after ${how})`, JSON.stringify(await counts()) === JSON.stringify(full) && diff(baseline, await stored()).length === 0, await counts())
  // That spot is Delete project in the unarmed menu, so the click may have
  // asked the delete question instead; cancel whatever is asked
  if (await page.locator('[role="alertdialog"]').count()) await page.locator('[role="alertdialog"] button:has-text("Cancel")').click()
  if (!(await menuButton('New project').count())) await openMenu()
}

// c) Yes, clear, then undo
await menuButton('Clear board').click(); await page.waitForTimeout(150)
await menuButton('Yes, clear').click(); await page.waitForTimeout(800)
check('c) Yes, clear empties the board', (await counts()).nodes === 0 && (await counts()).edges === 0, await counts())
check('c) ...closes the menu', (await menuButton('New project').count()) === 0)
const cleared = await stored()
check('c) ...and the empty board is saved', cleared.nodes.length === 0 && cleared.edges.length === 0, { nodes: cleared.nodes.length, edges: cleared.edges.length })
await page.locator(CANVAS).click({ position: { x: 600, y: 500 } }); await page.waitForTimeout(150)
await page.keyboard.press('ControlOrMeta+z'); await page.waitForTimeout(1000)
check('c) one undo brings back every card, sticky and arrow', JSON.stringify(await counts()) === JSON.stringify(full), await counts())
check('c) ...and the stored board equals the one before the clear', diff(baseline, await stored()).length === 0, diff(baseline, await stored()))
await page.reload(); await page.waitForSelector(CANVAS); await page.waitForTimeout(1500)
check('c) after a reload the whole board is there', JSON.stringify(await counts()) === JSON.stringify(full), await counts())
check('c) ...with saving not paused', (await page.locator('[data-testid="save-paused"], [data-testid="save-failed"]').count()) === 0)
check('c) ...and the stored board still equals the one before the clear', diff(baseline, await stored()).length === 0, diff(baseline, await stored()))

// f) a project switch with the clear confirm open
await openMenu()
await menuButton('Clear board').click(); await page.waitForTimeout(150)
const armedAt = await menuButton('Yes, clear').boundingBox()
await menuButton('Other board').click(); await page.waitForTimeout(1500)
check('f) choosing another project with the clear confirm open closes the menu', (await menuButton('New project').count()) === 0)
const otherBefore = await stored('other')
const otherCounts = await counts()
check('f) ...and opens that board', otherCounts.nodes === 2, otherCounts)
await openMenu()
check('f) reopened on the new board, the menu asks nothing', (await menuButton('Yes, clear').count()) === 0 && (await menuButton('Clear board').count()) === 1)
await page.mouse.click(armedAt.x + armedAt.width / 2, armedAt.y + armedAt.height / 2); await page.waitForTimeout(600)
check('f) ...and one click where Yes, clear was leaves the new board and its stored copy alone', JSON.stringify(await counts()) === JSON.stringify(otherCounts) && diff(otherBefore, await stored('other')).length === 0, { counts: await counts(), diff: diff(otherBefore, await stored('other')) })
if (await page.locator('[role="alertdialog"]').count()) await page.locator('[role="alertdialog"] button:has-text("Cancel")').click()
if (!(await menuButton('New project').count())) await openMenu()

// g) Clear board… on an empty board
await menuButton('Empty board').click(); await page.waitForTimeout(1500)
check('g) the empty board opens empty', (await counts()).nodes === 0)
await openMenu()
await menuButton('Clear board').click(); await page.waitForTimeout(150)
await menuButton('Yes, clear').click(); await page.waitForTimeout(800)
const emptyAfter = await stored('empty')
check('g) clearing an empty board leaves it empty, stored and shown', (await counts()).nodes === 0 && emptyAfter.nodes.length === 0 && emptyAfter.edges.length === 0, emptyAfter)
check('g) ...with no banner', (await page.locator('[data-testid="save-paused"], [data-testid="save-failed"]').count()) === 0)
await page.locator(CANVAS).click({ position: { x: 600, y: 500 } }); await page.waitForTimeout(150)
await page.keyboard.press('ControlOrMeta+z'); await page.waitForTimeout(800)
check('g) ...and undo leaves it empty', (await counts()).nodes === 0 && (await stored('empty')).nodes.length === 0)
check('g) the other boards are untouched', diff(otherBefore, await stored('other')).length === 0 && diff(baseline, await stored()).length === 0)

// e) the ? opens the tour
const help = page.locator(`${BAR} button[title="Help and tour"]`)
check('e) the bar has a ? button and no Help label', (await help.count()) === 1 && (await page.locator(`${BAR} button:text-is("Help")`).count()) === 0)
const bar = await page.locator(BAR).boundingBox(), q = await help.boundingBox()
check('e) ...at the right edge of the bar', bar.x + bar.width - (q.x + q.width) < 40, { bar, q })
await help.click(); await page.waitForTimeout(800)
check('e) the ? opens the tour', (await page.locator('text=Welcome to CM Workshop').count()) >= 1)

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
