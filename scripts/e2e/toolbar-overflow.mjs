#!/usr/bin/env node
/**
 * End-to-end proof that the main bar fits every common window by moving its
 * least-used items into More, one at a time, instead of collapsing whole.
 * Viewport widths are CSS pixels, so 1536, 1382, 1210 and 1024 are 1920,
 * 1728, 1512 and 1280 at 125% zoom.
 *
 *   h) at 1920 nothing is in More: every item is in the bar, in its order,
 *      with the wordmark and the whole project name
 *   a) at each of nine widths the bar stays one 64px row and no item passes
 *      its right edge
 *   b) at each width New content type, Find, To Contentful, the project
 *      name and the ? are in the bar; Undo and Redo sit between the project
 *      name and New content type and are never in More; and a type typed
 *      and added reaches placement
 *   c) at each width every action is offered exactly once, in the bar or in
 *      More: Arrange's two layouts, Share's link and PNG, Kinds, Import
 *   d) narrowing from 1920 to 1000 in 40px steps, More only gains items, in
 *      the order Kinds, Import, Share, Arrange; widening empties it again
 *   f) at 1280 and 1512 no dropdown or menu reaches past the window
 *   g) the stored board is unchanged by all of the above
 *   i) at 1024 on a board with a very long name, the bar is still one row,
 *      the name is cut to fit, and Undo and Redo keep their place
 *   e) with everything in More, each item works (Kinds and Import open their
 *      dialogs, Share opens its link dialog and exports a PNG, Arrange moves
 *      the cards), and More closes after a choice, on Esc and on a click
 *      outside; left open while the window widens until it empties, it
 *      comes back closed when the window narrows again
 *
 * Lines starting MEASURE report the widths at which each step happens.
 *
 * Usage, against a PRODUCTION build (dev mode double-runs effects):
 *   npm run build && PORT=3124 npm run start &
 *   node scripts/e2e/toolbar-overflow.mjs            # defaults to http://localhost:3124
 *
 * Needs Google Chrome installed (launched through playwright-core's `chrome`
 * channel) and APP_PASSWORD in .env.local, or a server started with
 * ALLOW_NO_PASSWORD=1 and no code. Exits non-zero on any failure.
 */
import { launch, openApp } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:3124'
const CANVAS = '[data-tour="canvas"]'
const BAR = '[data-testid="main-bar"]'
const MORE_BUTTON = `${BAR} button[aria-haspopup="menu"]`
const MORE_MENU = '[data-testid="more-menu"]'
const ID = 'overflow'
const HEIGHT = 900
const WIDTHS = [1920, 1728, 1536, 1512, 1440, 1382, 1280, 1210, 1024]
const DROP_ORDER = ['kinds', 'import', 'share', 'arrange']
const ACTIONS = ['arrange-reference', 'arrange-kind', 'share-link', 'share-png', 'kinds', 'import']

const browser = await launch()
const { page } = await openApp(browser, base, { acceptDownloads: true })
page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 200)))
const fails = []
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra !== undefined ? `  [${JSON.stringify(extra)}]` : ''}`)
  if (!cond) fails.push(name)
}
const LONG_NAME = 'Ring global product catalogue and editorial content model for EMEA and APAC'
await page.evaluate(({ id, LONG_NAME }) => {
  const f = (fid, name, type = 'text') => ({ id: fid, name, type, required: false, isArray: false })
  // A typical project name, about 200px in the bar
  localStorage.setItem('cm-workshop-projects', JSON.stringify([{ id, name: 'Acme customer content model', updatedAt: 2 }, { id: 'long-name', name: LONG_NAME, updatedAt: 1 }]))
  localStorage.setItem('cm-workshop-project-long-name', JSON.stringify({ nodes: [
    { id: 'l1', type: 'contentType', position: { x: 0, y: 0 }, data: { label: 'Long', fields: [] } },
  ], edges: [] }))
  localStorage.setItem(`cm-workshop-project-${id}`, JSON.stringify({ nodes: [
    { id: 'post', type: 'contentType', position: { x: 0, y: 0 }, data: { label: 'Post', fields: [f('title', 'Title'), f('author', 'Author', 'reference')] } },
    { id: 'person', type: 'contentType', position: { x: 900, y: 600 }, data: { label: 'Person', fields: [f('name', 'Name')] } },
    { id: 'page', type: 'contentType', position: { x: 300, y: 900 }, data: { label: 'Page', fields: [f('slug', 'Slug')] } },
  ], edges: [{ id: 'e1', source: 'post', target: 'person', sourceHandle: 'field-author', style: { stroke: '#0891B2', strokeWidth: 2 } }] }))
  localStorage.setItem('cm-workshop-current', id)
  localStorage.setItem('cm-workshop-tour-seen', '1')
  localStorage.setItem('cm-workshop-nav-hint-seen', '1')
  localStorage.setItem('cm-workshop-cards-hint-seen', '1')
}, { id: ID, LONG_NAME })
await page.setViewportSize({ width: 1920, height: HEIGHT })
await page.goto(base + '/'); await page.waitForSelector(CANVAS); await page.waitForTimeout(1500)

const stored = () => page.evaluate((id) => localStorage.getItem(`cm-workshop-project-${id}`), ID)
const setWidth = async (width) => { await page.setViewportSize({ width, height: HEIGHT }); await page.waitForTimeout(250) }
const clickOutside = async () => { const cv = await page.locator(CANVAS).boundingBox(); await page.mouse.click(cv.x + cv.width * 0.6, cv.y + cv.height * 0.6); await page.waitForTimeout(150) }
/** What the bar shows right now, read from the page. */
const bar = () => page.evaluate(({ BAR, DROP_ORDER }) => {
  const el = document.querySelector(BAR)
  const r = el.getBoundingClientRect()
  const rect = (sel) => { const e = el.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, right: b.right, width: b.width } }
  const items = {}
  for (const id of ['add-type', 'find-type', ...DROP_ORDER, 'export']) items[id] = rect(`[data-tour="${id}"]`)
  const project = el.querySelector('button[title="Switch project"]')
  const twin = el.querySelector('[data-measure="project"]')
  const visible = [...el.querySelectorAll('button, input')].filter((b) => !b.closest('[aria-hidden]') && !b.closest('.top-full') && b.getClientRects().length).map((b) => b.getBoundingClientRect())
  return {
    height: r.height, right: r.right, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
    maxRight: Math.max(...visible.map((b) => b.right)),
    items,
    inBar: DROP_ORDER.filter((id) => items[id]),
    wordmark: !!el.querySelector('[data-bar-logo] span'),
    project: project ? { width: project.getBoundingClientRect().width, right: project.getBoundingClientRect().right, natural: twin.getBoundingClientRect().width } : null,
    help: rect('button[title="Help and tour"]'),
    undo: rect('button[aria-label="Undo"]'),
    redo: rect('button[aria-label="Redo"]'),
    more: !!el.querySelector('button[aria-haspopup="menu"]'),
  }
}, { BAR, DROP_ORDER })
const hidden = (b) => DROP_ORDER.filter((id) => !b.inBar.includes(id))
/** Every action More offers, read with More open, then closed again. */
const moreActions = async () => {
  if (!(await page.locator(MORE_BUTTON).count())) return []
  await page.locator(MORE_BUTTON).click(); await page.waitForTimeout(150)
  const actions = await page.locator(`${MORE_MENU} [data-action]`).evaluateAll((els) => els.map((e) => e.dataset.action))
  await page.keyboard.press('Escape'); await page.waitForTimeout(100)
  return actions
}
/** The actions a bar dropdown offers, read with it open. */
const dropdownActions = async (tour) => {
  await page.locator(`${BAR} button[data-tour="${tour}"]`).click(); await page.waitForTimeout(150)
  const actions = await page.locator(`${BAR} .top-full [data-action]`).evaluateAll((els) => els.map((e) => e.dataset.action))
  await clickOutside()
  return actions
}
const baseline = await stored()

// h) 1920 is the full bar
let b = await bar()
check('h) at 1920 nothing is in More', !b.more && hidden(b).length === 0, b.inBar)
check('h) ...the wordmark shows and the project name is whole', b.wordmark && b.project && Math.abs(b.project.width - b.project.natural) < 1, b.project)
const order = ['add-type', 'find-type', 'arrange', 'share', 'kinds', 'import', 'export'].map((id) => b.items[id]?.x ?? -1)
check('h) ...and the items are in their order: New content type, Find, Arrange, Share, Kinds, Import, To Contentful', order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1])), order)

for (const width of WIDTHS) {
  await setWidth(width)
  b = await bar()
  console.log(`MEASURE ${width}: wordmark ${b.wordmark ? 'shown' : 'hidden'}, project ${Math.round(b.project.width)} of ${Math.round(b.project.natural)}px, in More: ${hidden(b).join(', ') || 'nothing'}`)
  // a) one row inside the bar
  check(`a) ${width}: the bar is one 64px row with nothing past its right edge`, b.height === 64 && b.scrollWidth <= b.clientWidth && b.maxRight <= b.right + 0.5, { height: b.height, scroll: b.scrollWidth, client: b.clientWidth, maxRight: b.maxRight, right: b.right })
  // b) the core stays, and adding a type still reaches placement
  const core = ['add-type', 'find-type', 'export'].every((id) => b.items[id] && b.items[id].right <= b.right) && b.project && b.help
  check(`b) ${width}: New content type, Find, To Contentful, the project name and the ? are in the bar`, !!core, { items: b.items, help: b.help })
  const pinned = b.undo && b.redo && b.project && b.items['add-type'] && b.undo.x > b.project.right && b.redo.x > b.undo.x && b.redo.right < b.items['add-type'].x
  check(`b) ${width}: Undo and Redo are in the bar, between the project name and New content type`, !!pinned, { project: b.project, undo: b.undo, redo: b.redo, add: b.items['add-type'] })
  const moreHolds = await moreActions()
  check(`b) ${width}: ...and More does not offer them`, !moreHolds.some((a) => /undo|redo/i.test(a)), moreHolds)
  await page.locator(`${BAR} input[placeholder="New content type…"]`).fill(`Type ${width}`)
  await page.keyboard.press('Enter'); await page.waitForTimeout(150)
  // The placement ghost and its hint follow the pointer, so they appear once it moves over the board
  const cv = await page.locator(CANVAS).boundingBox()
  await page.mouse.move(cv.x + cv.width * 0.5, cv.y + cv.height * 0.5, { steps: 4 }); await page.waitForTimeout(200)
  check(`b) ${width}: a type typed and added reaches placement`, (await page.locator('text=Click to place · Esc to cancel').count()) === 1)
  await page.keyboard.press('Escape'); await page.waitForTimeout(150)
  // c) every action exactly once
  const offered = [
    ...(b.inBar.includes('arrange') ? await dropdownActions('arrange') : []),
    ...(b.inBar.includes('share') ? await dropdownActions('share') : []),
    ...(b.inBar.includes('kinds') ? ['kinds'] : []),
    ...(b.inBar.includes('import') ? ['import'] : []),
    ...(await moreActions()),
  ]
  const once = ACTIONS.every((a) => offered.filter((x) => x === a).length === 1) && offered.length === ACTIONS.length
  check(`c) ${width}: every action is offered exactly once, in the bar or in More, and To Contentful is in the bar`, once && !!b.items.export, offered.sort())
}

// d) narrowing only adds to More, in order; widening empties it
const sweep = []
for (let width = 1920; width >= 1000; width -= 40) { await setWidth(width); sweep.push({ width, hidden: hidden(await bar()) }) }
const prefixes = sweep.every((s) => JSON.stringify(s.hidden) === JSON.stringify(DROP_ORDER.slice(0, s.hidden.length)))
const grows = sweep.every((s, i) => i === 0 || s.hidden.length >= sweep[i - 1].hidden.length)
check('d) narrowing to 1000, More only gains items, in the order Kinds, Import, Share, Arrange', prefixes && grows, sweep.map((s) => `${s.width}:${s.hidden.length}`))
const back = []
for (let width = 1000; width <= 1920; width += 40) { await setWidth(width); back.push(hidden(await bar()).length) }
await setWidth(1920)
check('d) widening again, More only loses items and is gone at 1920', back.every((n, i) => i === 0 || n <= back[i - 1]) && !(await bar()).more, back)
/** The widest width at which `test` holds, between lo (holds) and hi (does not). */
const threshold = async (test, lo = 700, hi = 1920) => {
  await setWidth(lo)
  if (!test(await bar())) return null
  while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); await setWidth(mid); if (test(await bar())) lo = mid; else hi = mid }
  return lo
}
console.log(`MEASURE wordmark hides at ${await threshold((x) => !x.wordmark)}px and below`)
console.log(`MEASURE project name starts to shrink at ${await threshold((x) => x.project.width < x.project.natural - 0.5)}px and below`)
for (const id of DROP_ORDER) console.log(`MEASURE ${id} is in More at ${await threshold((x) => !x.inBar.includes(id))}px and below`)

// f) nothing opens past the window at 1280 and 1512
for (const width of [1280, 1512]) {
  await setWidth(width)
  const inside = () => page.evaluate(({ BAR, MORE_MENU }) => [...document.querySelectorAll(`${BAR} .top-full, ${MORE_MENU}`)].every((m) => { const r = m.getBoundingClientRect(); return r.x >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }), { BAR, MORE_MENU })
  const opened = []
  await page.locator(`${BAR} button[title="Switch project"]`).click(); await page.waitForTimeout(150)
  opened.push(['Project', await inside()]); await page.keyboard.press('Escape'); await page.waitForTimeout(100)
  await page.locator(`${BAR} [data-tour="find-type"] button`).click(); await page.waitForTimeout(200)
  opened.push(['Find', await inside()]); await page.keyboard.press('Escape'); await clickOutside()
  for (const id of ['arrange', 'share']) {
    if (!(await bar()).inBar.includes(id)) continue
    await page.locator(`${BAR} button[data-tour="${id}"]`).click(); await page.waitForTimeout(150)
    opened.push([id, await inside()]); await clickOutside()
  }
  if (await page.locator(MORE_BUTTON).count()) {
    await page.locator(MORE_BUTTON).click(); await page.waitForTimeout(150)
    opened.push(['More', await inside()]); await page.keyboard.press('Escape'); await page.waitForTimeout(100)
  }
  check(`f) ${width}: no dropdown or menu reaches past the window`, opened.every(([, ok]) => ok), opened)
}

// g) none of it touched the stored board
await setWidth(1920)
check('g) the stored board is unchanged by resizing and by opening and closing every menu', (await stored()) === baseline)

// e) with everything in More, every item works
let narrow = null
for (let width = 1000; width >= 600 && narrow === null; width -= 20) { await setWidth(width); if (hidden(await bar()).length === DROP_ORDER.length) narrow = width }
check('e) there is a width with every droppable item in More', narrow !== null, narrow)
if (narrow !== null) {
  console.log(`MEASURE everything is in More at ${narrow}px`)
  const choose = async (action) => {
    await page.locator(MORE_BUTTON).click(); await page.waitForTimeout(150)
    await page.locator(`${MORE_MENU} [data-action="${action}"]`).click(); await page.waitForTimeout(300)
  }
  const closeDialog = async () => { await page.mouse.click(5, HEIGHT - 5); await page.waitForTimeout(200) }
  const moreClosed = async () => (await page.locator(MORE_MENU).count()) === 0
  await choose('kinds')
  check('e) Kinds in More opens the Kinds dialog and closes More', (await page.locator('text=Content Type Kinds').count()) === 1 && await moreClosed())
  await closeDialog()
  await choose('import')
  check('e) Import in More opens the import dialog', (await page.locator('h2:has-text("Import from Contentful")').count()) === 1 && await moreClosed())
  await closeDialog()
  await choose('share-link')
  check('e) Share link in More opens the share dialog', (await page.locator('text=Share this board').count()) === 1 && await moreClosed())
  await closeDialog()
  const download = page.waitForEvent('download', { timeout: 20000 }).catch(() => null)
  await choose('share-png')
  const file = await download
  check('e) Export to PNG in More downloads a PNG', !!file && file.suggestedFilename().endsWith('.png'), file?.suggestedFilename())
  const positions = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.react-flow__node')].map((n) => [n.dataset.id, n.style.transform])))
  const before = await positions()
  await choose('arrange-reference'); await page.waitForTimeout(600)
  const after = await positions()
  check('e) Arrange by reference in More moves the cards', Object.keys(before).some((id) => before[id] !== after[id]) && await moreClosed(), { before, after })
  await page.locator(MORE_BUTTON).click(); await page.waitForTimeout(150)
  await page.keyboard.press('Escape'); await page.waitForTimeout(150)
  check('e) Esc closes More', await moreClosed())
  await page.locator(MORE_BUTTON).click(); await page.waitForTimeout(150)
  await clickOutside()
  check('e) a click outside closes More', await moreClosed())
  await page.locator(MORE_BUTTON).click(); await page.waitForTimeout(150)
  await setWidth(1920)
  check('e) widening until everything fits takes More away', (await page.locator(MORE_BUTTON).count()) === 0)
  await setWidth(narrow)
  check('e) ...and narrowing again brings More back closed, not reopened', (await page.locator(MORE_BUTTON).count()) === 1 && await moreClosed())
}

// i) a very long project name at 1024
await setWidth(1920)
await page.locator('button[title="Switch project"]').click(); await page.waitForTimeout(150)
await page.locator(`button:has-text("${LONG_NAME.slice(0, 30)}")`).first().click(); await page.waitForTimeout(1500)
await setWidth(1024)
b = await bar()
console.log(`MEASURE 1024, long name: project ${Math.round(b.project?.width ?? 0)} of ${Math.round(b.project?.natural ?? 0)}px, in More: ${hidden(b).join(', ') || 'nothing'}`)
check('i) 1024 with a long name: the bar is one 64px row with nothing past its right edge', b.height === 64 && b.scrollWidth <= b.clientWidth && b.maxRight <= b.right + 0.5, { height: b.height, scroll: b.scrollWidth, client: b.clientWidth, maxRight: b.maxRight, right: b.right })
check('i) ...the name is cut to fit', !!b.project && b.project.width < b.project.natural, b.project)
const pinnedLong = b.undo && b.redo && b.project && b.items['add-type'] && b.undo.x > b.project.right && b.redo.right < b.items['add-type'].x
check('i) ...and Undo and Redo sit between the name and New content type', !!pinnedLong, { project: b.project, undo: b.undo, redo: b.redo, add: b.items['add-type'] })

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
