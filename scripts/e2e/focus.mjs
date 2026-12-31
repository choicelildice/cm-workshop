#!/usr/bin/env node
/**
 * End-to-end proof of Focus: the selection toolbar's Focus fades every other
 * content type until Show all.
 *
 * Five types in a row (Alpha, Bravo, Charlie, Delta, Echo), a sticky at the
 * left and an image at the right. Alpha references Bravo and Charlie.
 *   a) Alpha and Bravo selected, Focus fades the other three and the edge to
 *      Charlie, and the banner reads "Focused on 2 of 5 types"; Undo stays
 *      disabled, since a focus is not an edit
 *   b) after Esc, and after a click on empty canvas, the board is still focused
 *   c) a Cmd-click on a faded type un-fades it and selects it, and the count
 *      is 3; a Cmd-click on a focused type changes only the selection
 *   d) a box over faded types selects them without un-fading them; Add
 *      selected then adds them. Focus again on a new selection replaces it
 *   e) a plain click on a faded type narrows the selection to it, and it
 *      stays faded
 *   f) with two focused types compared, a Cmd-click on a faded type adds a
 *      column and un-fades it
 *   g) Show all ends the focus; so does a reload, and so does a switch to
 *      another board and back
 *   h) the stored board is unchanged by all of the above: no opacity, no
 *      focus state, on cards or edges, and neither board changes on a switch
 *   i) the sticky and the image are never faded
 *   j) a type added from the bar while focused joins it at once
 *   k) deleting a focused type lowers the count, and undo brings it back
 *      focused; deleting the last focused type ends the focus, and undo
 *      brings it back unfocused
 *   l) a faded type that is selected shows at 60%, and at 30% once deselected
 *   m) with saving failed, the Focus banner sits below the save banner
 *   n) Duplicate while focused: the copy of a focused type and the copy of a
 *      faded type both arrive in the focus, and the faded original stays faded
 *   o) Clear board while focused ends the focus, and undo brings the board
 *      back unfocused
 *   p) Find jumping to a faded type leaves it faded and the count as it was
 *
 * Usage, against a PRODUCTION build (dev mode double-runs effects):
 *   npm run build && PORT=3124 npm run start &
 *   node scripts/e2e/focus.mjs            # defaults to http://localhost:3124
 *
 * Needs Google Chrome installed (launched through playwright-core's `chrome`
 * channel) and APP_PASSWORD in .env.local, or a server started with
 * ALLOW_NO_PASSWORD=1 and no code. Exits non-zero on any failure.
 */
import { launch, openApp, fillStorage, freeStorage } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:3124'
const CANVAS = '[data-tour="canvas"]'
const TOOLBAR = '[data-testid="selection-toolbar"]'
const MATRIX = '[data-testid="compare-matrix"]'
const BANNER = '[data-testid="focus-banner"]'
const UNDO = '[data-testid="main-bar"] button[aria-label="Undo"]'
const ID = 'focus'
const fails = []
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra !== undefined ? `  [${JSON.stringify(extra)}]` : ''}`)
  if (!cond) fails.push(name)
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
/** Paths at which two stored boards differ, for a failing check's report. */
const diff = (x, y, at = '') => {
  if (JSON.stringify(x) === JSON.stringify(y)) return []
  if (typeof x !== 'object' || typeof y !== 'object' || x === null || y === null) return [`${at}: ${JSON.stringify(x)} -> ${JSON.stringify(y)}`]
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].flatMap((k) => diff(x[k], y[k], `${at}.${Array.isArray(x) ? (x[k]?.id ?? k) : k}`))
}
const sameBoard = (x, y) => diff(x, y).length === 0

const browser = await launch()
const { page } = await openApp(browser, base)
page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 200)))

await page.evaluate((id) => {
  const ref = { id: 'ref', name: 'Links', type: 'reference', required: false, isArray: true }
  const type = (tid, label, x, fields = []) => ({ id: tid, type: 'contentType', position: { x, y: 0 }, data: { label, fields } })
  const nodes = [
    { id: 'note', type: 'sticky', position: { x: -450, y: 0 }, width: 200, height: 150, data: { text: 'note', color: '#FFCEE0' } },
    type('alpha', 'Alpha', 0, [ref]),
    type('bravo', 'Bravo', 260),
    type('charlie', 'Charlie', 520),
    type('delta', 'Delta', 780),
    type('echo', 'Echo', 1040),
    { id: 'pic', type: 'image', position: { x: 1300, y: 0 }, data: { label: 'pic.png' } },
  ]
  const edges = [
    { id: 'e-ab', source: 'alpha', target: 'bravo', sourceHandle: 'field-ref' },
    { id: 'e-ac', source: 'alpha', target: 'charlie', sourceHandle: 'field-ref' },
  ]
  localStorage.clear()
  localStorage.setItem('cm-workshop-projects', JSON.stringify([{ id, name: 'Focus board', updatedAt: 2 }, { id: 'other', name: 'Other board', updatedAt: 1 }]))
  localStorage.setItem(`cm-workshop-project-${id}`, JSON.stringify({ nodes, edges }))
  localStorage.setItem('cm-workshop-project-other', JSON.stringify({ nodes: [type('o1', 'Elsewhere', 0)], edges: [] }))
  localStorage.setItem('cm-workshop-current', id)
  localStorage.setItem('cm-workshop-tour-seen', '1')
  localStorage.setItem('cm-workshop-nav-hint-seen', '1')
  localStorage.setItem('cm-workshop-cards-hint-seen', '1')
}, ID)
await page.goto(base + '/'); await page.waitForSelector(CANVAS); await page.waitForTimeout(1500)

const node = (id) => `.react-flow__node[data-id="${id}"]`
const centre = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
const topmostIn = (p, sel) => page.evaluate(({ p, sel }) => !!document.elementFromPoint(p.x, p.y)?.closest(sel), { p, sel })
const selectedIds = () => page.evaluate(() => [...document.querySelectorAll('.react-flow__node.selected')].map((n) => n.dataset.id).sort())
/** Each card's inline opacity: '' when not faded. */
const opacities = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.react-flow__node')].map((n) => [n.dataset.id, n.style.opacity])))
const faded = async () => Object.entries(await opacities()).filter(([, o]) => o !== '').map(([id]) => id).sort()
const edgeOpacity = (id) => page.evaluate((id) => document.querySelector(`.react-flow__edge[data-id="${id}"] path.react-flow__edge-path`)?.style.opacity ?? null, id)
/** The banner's items, one space apart, or null when there is no banner. */
const banner = () => page.evaluate((sel) => {
  const el = document.querySelector(sel)
  return el ? [...el.children].map((c) => c.textContent.trim()).join(' ') : null
}, BANNER)
const stored = (id = ID) => page.evaluate((id) => JSON.parse(localStorage.getItem(`cm-workshop-project-${id}`)), id)
/** Anything the view could leak into a stored board. */
const leaks = (b) => [
  ...b.nodes.filter((n) => n.style?.opacity !== undefined || n.selected).map((n) => n.id),
  ...b.edges.filter((e) => e.style?.opacity !== undefined).map((e) => e.id),
  ...(JSON.stringify(b).match(/focus/gi) ?? []),
]
const header = async (id) => {
  const b = await page.locator(`${node(id)} .rounded-t-lg`).boundingBox()
  return { x: b.x + Math.min(30, b.width / 2), y: centre(b).y }
}
const clickOn = async (id, modifier) => {
  const p = id === 'note' || id === 'pic' ? centre(await page.locator(node(id)).boundingBox()) : await header(id)
  if (!(await topmostIn(p, node(id)))) check(`(setup) ${id} is the topmost element at its click point`, false, p)
  if (modifier) await page.keyboard.down(modifier)
  await page.mouse.click(p.x, p.y)
  if (modifier) await page.keyboard.up(modifier)
  await page.waitForTimeout(300)
}
/** A box from below the cards, on empty canvas, swept up through their headers. */
const boxOver = async (ids) => {
  const boxes = await Promise.all(ids.map((id) => page.locator(node(id)).boundingBox()))
  const left = Math.min(...boxes.map((b) => b.x)), right = Math.max(...boxes.map((b) => b.x + b.width))
  const top = Math.min(...boxes.map((b) => b.y)), bottom = Math.max(...boxes.map((b) => b.y + b.height))
  const start = { x: left + 10, y: bottom + 30 }
  if (!(await topmostIn(start, '.react-flow__pane'))) check('(setup) the box starts on empty canvas', false, start)
  await page.mouse.move(start.x, start.y); await page.mouse.down()
  await page.mouse.move(right - 10, top + 8, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(300)
}
const cv = await page.locator(CANVAS).boundingBox()
const empty = { x: cv.x + cv.width * 0.8, y: cv.y + cv.height * 0.85 }
const placeAt = { x: cv.x + cv.width * 0.4, y: cv.y + cv.height * 0.8 }
const clickEmpty = async () => { await page.mouse.click(empty.x, empty.y); await page.waitForTimeout(250) }
const pressFocus = async () => { await page.locator(`${TOOLBAR} button:has-text("Focus")`).click(); await page.waitForTimeout(300) }
const focusOn = async (ids) => {
  await clickEmpty()
  await clickOn(ids[0])
  for (const id of ids.slice(1)) await clickOn(id, 'Shift')
  await pressFocus()
}
const switchTo = async (name) => {
  await page.locator('button[title="Switch project"]').click(); await page.waitForTimeout(200)
  await page.locator(`button:has-text("${name}")`).last().click(); await page.waitForTimeout(1500)
}

check('seed: five types, a sticky and an image', (await page.locator('.react-flow__node').count()) === 7)
check('seed: the empty-canvas points are clear', await topmostIn(empty, '.react-flow__pane') && await topmostIn(placeAt, '.react-flow__pane'))
// A board's first open stores React Flow's measured sizes on its cards, so
// Other is visited once before either stored copy is taken
await switchTo('Other board'); await switchTo('Focus board')
const baseline = await stored()
check('seed: nothing is faded and there is no banner', (await faded()).length === 0 && (await banner()) === null)

// a) Focus on two of five
await focusOn(['alpha', 'bravo'])
check('a) Focus fades the other three types', same(await faded(), ['charlie', 'delta', 'echo']), await opacities())
const o = await opacities()
check('a) ...at 30%', o.charlie === '0.3' && o.delta === '0.3' && o.echo === '0.3', o)
check('a) the banner reads Focused on 2 of 5 types, with Show all and no Add selected', (await banner()) === 'Focused on 2 of 5 types Show all', await banner())
check('a) the edge to a faded type fades, the edge between focused types does not', (await edgeOpacity('e-ac')) === '0.1' && (await edgeOpacity('e-ab')) !== '0.1', { ac: await edgeOpacity('e-ac'), ab: await edgeOpacity('e-ab') })
check('a) Undo stays disabled: a focus is not an edit', !(await page.locator(UNDO).isEnabled()))
// i) never faded
check('i) the sticky and the image are not faded', !(await faded()).includes('note') && !(await faded()).includes('pic'), await opacities())

// b) Esc and an empty-canvas click leave it on
await page.keyboard.press('Escape'); await page.waitForTimeout(250)
check('b) after Esc the board is still focused', (await banner())?.startsWith('Focused on 2 of 5') && same(await faded(), ['charlie', 'delta', 'echo']), await banner())
await clickEmpty()
check('b) after an empty-canvas click it is still focused, and nothing is selected', (await banner())?.startsWith('Focused on 2 of 5') && same(await faded(), ['charlie', 'delta', 'echo']) && (await selectedIds()).length === 0, { banner: await banner(), selected: await selectedIds() })

// c) Cmd-click joins a faded type; on a focused type it only selects
await clickOn('charlie', 'Meta')
check('c) a Cmd-click on a faded type un-fades it', same(await faded(), ['delta', 'echo']), await opacities())
check('c) ...the count is 3', (await banner())?.startsWith('Focused on 3 of 5 types'), await banner())
check('c) ...and it is selected', same(await selectedIds(), ['charlie']), await selectedIds())
await clickOn('bravo', 'Meta')
check('c) a Cmd-click on a focused type changes only the selection', same(await selectedIds(), ['bravo', 'charlie']) && (await banner())?.startsWith('Focused on 3 of 5') && same(await faded(), ['delta', 'echo']), { selected: await selectedIds(), banner: await banner() })

// d) a box selects faded types without adding them; Add selected adds them
await clickEmpty()
await boxOver(['delta', 'echo'])
check('d) a box over faded types selects them', same(await selectedIds(), ['delta', 'echo']), await selectedIds())
check('d) ...without un-fading them', same(await faded(), ['delta', 'echo']) && (await banner())?.startsWith('Focused on 3 of 5'), { faded: await faded(), banner: await banner() })
// l) selected faded types are readable
check('l) selected faded types show at 60%', (await opacities()).delta === '0.6' && (await opacities()).echo === '0.6', await opacities())
check('d) the banner offers Add selected', (await banner()) === 'Focused on 3 of 5 types Add selected Show all', await banner())
await page.locator(`${BANNER} button:has-text("Add selected")`).click(); await page.waitForTimeout(300)
check('d) Add selected adds them: nothing is faded, 5 of 5', (await faded()).length === 0 && (await banner()) === 'Focused on 5 of 5 types Show all', { faded: await faded(), banner: await banner() })
await focusOn(['alpha', 'bravo'])
check('d) Focus on a new selection replaces the focus', (await banner())?.startsWith('Focused on 2 of 5') && same(await faded(), ['charlie', 'delta', 'echo']), { banner: await banner(), faded: await faded() })

// e) and l) a plain click on a faded type
await clickOn('delta')
check('e) a plain click on a faded type narrows the selection to it', same(await selectedIds(), ['delta']), await selectedIds())
check('e) ...and it stays faded, at 60% while selected', same(await faded(), ['charlie', 'delta', 'echo']) && (await opacities()).delta === '0.6', await opacities())
await clickEmpty()
check('l) deselected, it is back at 30%', (await opacities()).delta === '0.3', await opacities())

// f) Compare inside Focus
await clickOn('alpha'); await clickOn('bravo', 'Shift')
await page.locator(`${TOOLBAR} button:has-text("Compare")`).click(); await page.waitForTimeout(400)
const columns = () => page.locator(`${MATRIX} [data-testid="compare-column"]`).count()
check('f) Compare on two focused types opens the matrix, both still focused', (await columns()) === 2 && same(await faded(), ['charlie', 'delta', 'echo']), { columns: await columns(), faded: await faded() })
await clickOn('echo', 'Meta')
check('f) a Cmd-click on a faded type adds a column', (await columns()) === 3, await columns())
check('f) ...and un-fades it', same(await faded(), ['charlie', 'delta']) && (await banner())?.startsWith('Focused on 3 of 5'), { faded: await faded(), banner: await banner() })
await page.keyboard.press('Escape'); await page.waitForTimeout(250)
check('f) Esc closes the matrix and leaves the focus', (await page.locator(MATRIX).count()) === 0 && (await banner())?.startsWith('Focused on 3 of 5'), await banner())

// h) nothing so far reached the stored board
await page.waitForTimeout(600)
let now = await stored()
check('h) the stored board is unchanged by focusing, joining, comparing and selecting', sameBoard(baseline, now) && leaks(now).length === 0, { diff: diff(baseline, now), leaks: leaks(now) })

// g) Show all
await page.locator(`${BANNER} button:has-text("Show all")`).click(); await page.waitForTimeout(300)
check('g) Show all ends the focus: no banner, nothing faded', (await banner()) === null && (await faded()).length === 0, { banner: await banner(), faded: await faded() })
check('g) ...and the edges are back', (await edgeOpacity('e-ac')) !== '0.1', await edgeOpacity('e-ac'))
// g) a reload ends it
await focusOn(['alpha'])
check('g) (setup) focused on one before the reload', (await banner())?.startsWith('Focused on 1 of 5'), await banner())
await page.reload(); await page.waitForSelector(CANVAS); await page.waitForTimeout(1500)
check('g) after a reload there is no banner and nothing is faded', (await banner()) === null && (await faded()).length === 0, { banner: await banner(), faded: await faded() })
now = await stored()
check('h) ...and the stored board is unchanged', sameBoard(baseline, now) && leaks(now).length === 0, { diff: diff(baseline, now), leaks: leaks(now) })
// g) a board switch ends it
const otherBefore = await stored('other')
await focusOn(['alpha', 'bravo'])
await switchTo('Other board')
check('g) on another board there is no banner and nothing is faded', (await page.locator(node('o1')).count()) === 1 && (await banner()) === null && (await faded()).length === 0, { banner: await banner() })
await switchTo('Focus board')
check('g) ...and back on the first board the focus is gone', (await page.locator(node('alpha')).count()) === 1 && (await banner()) === null && (await faded()).length === 0, { banner: await banner(), faded: await faded() })
await page.waitForTimeout(600)
now = await stored()
check('h) ...and neither stored board changed', sameBoard(baseline, now) && sameBoard(otherBefore, await stored('other')) && leaks(now).length === 0, { focus: diff(baseline, now), other: diff(otherBefore, await stored('other')) })

// j) a type added from the bar while focused joins it
await focusOn(['alpha', 'bravo'])
await page.locator('input[placeholder="New content type…"]').fill('Foxtrot')
await page.keyboard.press('Enter'); await page.waitForTimeout(200)
await page.mouse.move(placeAt.x - 20, placeAt.y - 20); await page.mouse.move(placeAt.x, placeAt.y, { steps: 4 })
await page.mouse.click(placeAt.x, placeAt.y); await page.waitForTimeout(700)
const fox = await page.evaluate(() => [...document.querySelectorAll('.react-flow__node')].find((n) => n.textContent.includes('Foxtrot'))?.dataset.id ?? null)
check('j) the new type is on the board', !!fox, fox)
check('j) ...not faded, and the count rises to 3 of 6', !!fox && !(await faded()).includes(fox) && (await banner())?.startsWith('Focused on 3 of 6 types'), { faded: await faded(), banner: await banner() })

// k) deleting focused types
if (fox) {
  await clickEmpty(); await clickOn(fox)
  await page.keyboard.press('Backspace'); await page.waitForTimeout(500)
  check('k) deleting a focused type lowers the count', (await page.locator(node(fox)).count()) === 0 && (await banner())?.startsWith('Focused on 2 of 5'), await banner())
  await page.locator(UNDO).click(); await page.waitForTimeout(500)
  check('k) undo brings it back focused', (await page.locator(node(fox)).count()) === 1 && !(await faded()).includes(fox) && (await banner())?.startsWith('Focused on 3 of 6'), { faded: await faded(), banner: await banner() })
}
await focusOn(['echo'])
check('k) (setup) focused on Echo alone', (await banner())?.startsWith('Focused on 1 of'), await banner())
await clickEmpty(); await clickOn('echo')
await page.keyboard.press('Backspace'); await page.waitForTimeout(500)
check('k) deleting the last focused type ends the focus', (await page.locator(node('echo')).count()) === 0 && (await banner()) === null && (await faded()).length === 0, { banner: await banner(), faded: await faded() })
await page.locator(UNDO).click(); await page.waitForTimeout(500)
check('k) ...and undo brings it back unfocused: no banner, nothing faded', (await page.locator(node('echo')).count()) === 1 && (await banner()) === null && (await faded()).length === 0, { banner: await banner(), faded: await faded() })

// n) Duplicate while focused
const typeIds = () => page.evaluate(() => [...document.querySelectorAll('.react-flow__node-contentType')].map((n) => n.dataset.id))
await focusOn(['alpha', 'bravo'])
const nStart = await banner()
let before = await typeIds()
await clickEmpty(); await clickOn('bravo')
await page.locator(`${TOOLBAR} button:has-text("Duplicate")`).click(); await page.waitForTimeout(500)
let copies = (await typeIds()).filter((id) => !before.includes(id))
check('n) (setup) focused on two, before duplicating', nStart?.startsWith('Focused on 2 of'), nStart)
check('n) the copy of a focused type arrives in the focus', copies.length === 1 && !(await faded()).includes(copies[0]) && (await banner())?.startsWith('Focused on 3 of'), { copies, faded: await faded(), banner: await banner() })
before = await typeIds()
await clickEmpty(); await clickOn('delta')
await page.locator(`${TOOLBAR} button:has-text("Duplicate")`).click(); await page.waitForTimeout(500)
copies = (await typeIds()).filter((id) => !before.includes(id))
check('n) the copy of a faded type arrives in the focus too', copies.length === 1 && !(await faded()).includes(copies[0]) && (await banner())?.startsWith('Focused on 4 of'), { copies, faded: await faded(), banner: await banner() })
check('n) ...and the faded original stays faded', (await faded()).includes('delta'), await faded())

// o) Clear board while focused
await clickEmpty()
await page.locator('button[title="Switch project"]').click(); await page.waitForTimeout(150)
await page.locator('button:has-text("Clear board")').click(); await page.waitForTimeout(150)
await page.locator('[role="alertdialog"] button:has-text("Yes, clear")').click(); await page.waitForTimeout(700)
check('o) Clear board while focused empties the board and ends the focus', (await page.locator('.react-flow__node').count()) === 0 && (await banner()) === null, await banner())
await page.locator(UNDO).click(); await page.waitForTimeout(700)
check('o) ...and undo brings the board back unfocused', (await page.locator(node('alpha')).count()) === 1 && (await banner()) === null && (await faded()).length === 0, { banner: await banner(), faded: await faded() })

// p) Find jumping to a faded type
await focusOn(['alpha', 'bravo'])
const pBanner = await banner()
await clickEmpty()
await page.locator('[data-testid="main-bar"] button[title^="Find a content type"]').click(); await page.waitForTimeout(150)
await page.locator('input[placeholder="Find a content type or field…"]').fill('Charlie')
await page.keyboard.press('Enter'); await page.waitForTimeout(600)
check('p) Find jumping to faded Charlie leaves it faded', (await faded()).includes('charlie'), await faded())
check('p) ...and the count as it was', (await banner()) === pBanner, { before: pBanner, now: await banner() })
await page.keyboard.press('Escape'); await page.waitForTimeout(200)

// m) the Focus banner under the save banner
await focusOn(['alpha', 'bravo'])
await fillStorage(page)
await page.locator('input[placeholder="New content type…"]').fill('Quota Golf')
await page.keyboard.press('Enter'); await page.waitForTimeout(200)
await page.mouse.move(placeAt.x + 200, placeAt.y - 20); await page.mouse.move(placeAt.x + 220, placeAt.y, { steps: 4 })
await page.mouse.click(placeAt.x + 220, placeAt.y); await page.waitForTimeout(1500)
const stack = await page.evaluate(({ BANNER }) => {
  const save = document.querySelector('[data-testid="save-failed"]')?.getBoundingClientRect()
  const focus = document.querySelector(BANNER)?.getBoundingClientRect()
  return save && focus ? { saveBottom: save.bottom, focusTop: focus.top, saveCentre: save.x + save.width / 2, focusCentre: focus.x + focus.width / 2 } : { save: !!save, focus: !!focus }
}, { BANNER })
check('m) with saving failed, both banners show', 'saveBottom' in stack, stack)
check('m) ...the Focus banner sits below the save banner, both centred', 'saveBottom' in stack && stack.focusTop >= stack.saveBottom && Math.abs(stack.saveCentre - stack.focusCentre) < 2, stack)
await freeStorage(page)

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
