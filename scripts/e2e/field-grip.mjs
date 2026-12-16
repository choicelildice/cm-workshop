#!/usr/bin/env node
/**
 * End-to-end proof of reordering fields by the grip.
 *
 * Post has Title, Author (a reference to Person), Body and Slug. Then:
 *   a) a slow grip drag, 1px a step, moves a field down by one, and up by one
 *   b) a fast grip drag moves a field down by one, and up by one
 *   c) mid-drag the rows open a gap: the next row has slid up a row
 *   d) Esc mid-drag puts the order back, and the release then does nothing
 *   e) a drag that ends on the field's own slot changes nothing and records
 *      no undo step: undo after it reverts the reorder before it
 *   f) a press-drag on a row's body moves the card and leaves the order alone
 *   g) a reordered reference field's arrow leaves from the field's new row
 *   h) the new order survives a reload
 *   i) a Shift-press and drag on a grip starts no box selection, and the
 *      field still reorders
 *   j) a press-drag on a row's body of a selected card moves the whole
 *      selection and leaves the order alone
 *   k) at zoom 0.5 a one-row grip drag still moves the field by one
 *   l) on a touchscreen, never touched by the mouse: tapping a row selects
 *      its card and shows the grip, a touch drag on the grip moves the field
 *      by one, and where the browser reports a coarse pointer the grip shows
 *      before anything is tapped
 *
 * Usage, against a PRODUCTION build (dev mode double-runs effects):
 *   npm run build && PORT=3124 npm run start &
 *   node scripts/e2e/field-grip.mjs http://localhost:3124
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
const ORIGINAL = ['Title', 'Author', 'Body', 'Slug']

async function seed(page) {
  await page.evaluate(() => {
    const f = (id, name, type = 'text') => ({ id, name, type, required: false, isArray: false })
    localStorage.clear()
    localStorage.setItem('cm-workshop-projects', JSON.stringify([{ id: 'grip', name: 'Grip', updatedAt: 1 }]))
    localStorage.setItem('cm-workshop-project-grip', JSON.stringify({ nodes: [
      { id: 'post', type: 'contentType', position: { x: 0, y: 0 }, data: { label: 'Post', fields: [f('title', 'Title'), f('author', 'Author', 'reference'), f('body', 'Body'), f('slug', 'Slug')] } },
      // Person sits left of Post: the field library floats over the board's
      // top-left corner, where it would cover the grips on Post's left edge
      { id: 'person', type: 'contentType', position: { x: -500, y: 0 }, data: { label: 'Person', fields: [f('name', 'Name')] } },
    ], edges: [{ id: 'e1', source: 'post', target: 'person', sourceHandle: 'field-author', style: { stroke: '#0891B2', strokeWidth: 2 } }] }))
    localStorage.setItem('cm-workshop-current', 'grip')
    localStorage.setItem('cm-workshop-tour-seen', '1')
    localStorage.setItem('cm-workshop-nav-hint-seen', '1')
    localStorage.setItem('cm-workshop-cards-hint-seen', '1')
  })
  await page.goto(base + '/'); await page.waitForSelector(CANVAS); await page.waitForTimeout(1500)
}

const POST = '.react-flow__node[data-id="post"]'
const order = (page) => page.evaluate((sel) => [...document.querySelectorAll(`${sel} [data-field-row]`)].map((r) => r.querySelector('span.flex-1')?.textContent), POST)
const rowHeight = async (page) => (await page.locator(`${POST} [data-field-row]`).first().boundingBox()).height
/** Screen centre of the grip on the row showing `name`, after hovering the row so it shows. */
async function gripOf(page, name) {
  const row = page.locator(`${POST} [data-field-row]`, { hasText: name }).first()
  const rb = await row.boundingBox()
  await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2); await page.waitForTimeout(100)
  const g = await row.locator('[data-grip]').boundingBox()
  return { x: g.x + g.width / 2, y: g.y + g.height / 2 }
}
/** Drags a field's grip by `rows` rows: 1px a step when slow, a few big steps when fast. */
async function gripDrag(page, name, rows, { slow = false } = {}) {
  const g = await gripOf(page, name)
  const dy = rows * (await rowHeight(page))
  await page.mouse.move(g.x, g.y); await page.mouse.down()
  if (slow) for (let i = 1; i <= Math.abs(dy); i++) await page.mouse.move(g.x, g.y + Math.sign(dy) * i)
  else await page.mouse.move(g.x, g.y + dy, { steps: 3 })
  await page.mouse.up(); await page.waitForTimeout(300)
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const selectedIds = (p) => p.evaluate(() => [...document.querySelectorAll('.react-flow__node.selected')].map((n) => n.dataset.id).sort())

const browser = await launch()
const { page } = await openApp(browser, base)
page.on('pageerror', (e) => console.log('   pageerror', String(e.message ?? e).slice(0, 120)))
await seed(page)
check('seed: Post shows its four fields in order', same(await order(page), ORIGINAL), await order(page))
/** True when the grip on the row showing `name` is the topmost element under its centre. */
const gripReachable = async (p, name) => {
  const g = await gripOf(p, name)
  return p.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-grip]'), g)
}
check('seed: every grip on Post is clear of the field library', (await Promise.all(ORIGINAL.map((n) => gripReachable(page, n)))).every(Boolean))

// a)
await gripDrag(page, 'Author', 1, { slow: true })
const slowDown = same(await order(page), ['Title', 'Body', 'Author', 'Slug'])
check('a) a slow grip drag moves Author down by one', slowDown, await order(page))
await gripDrag(page, 'Author', -1, { slow: true })
check('a) ...and a slow one moves it back up by one', slowDown && same(await order(page), ORIGINAL), await order(page))

// b)
await gripDrag(page, 'Body', 1)
const fastDown = same(await order(page), ['Title', 'Author', 'Slug', 'Body'])
check('b) a fast grip drag moves Body down by one', fastDown, await order(page))
await gripDrag(page, 'Body', -1)
check('b) ...and a fast one moves it back up by one', fastDown && same(await order(page), ORIGINAL), await order(page))

// c, d)
{
  const g = await gripOf(page, 'Title')
  const h = await rowHeight(page)
  await page.mouse.move(g.x, g.y); await page.mouse.down()
  await page.mouse.move(g.x, g.y + h, { steps: 4 }); await page.waitForTimeout(250)
  // The slide is in the card's own pixels, so it is compared with the row's unscaled height
  const { authorShift, rowLocal } = await page.evaluate((sel) => {
    const row = [...document.querySelectorAll(`${sel} [data-field-row]`)].find((r) => r.textContent.includes('Author'))
    return { authorShift: row ? new DOMMatrix(getComputedStyle(row).transform).m42 : null, rowLocal: row?.offsetHeight ?? 0 }
  }, POST)
  const slid = authorShift !== null && rowLocal > 0 && Math.abs(authorShift + rowLocal) < 1
  check('c) mid-drag the next row has slid up a row to open the gap', slid, { authorShift, rowLocal })
  await page.keyboard.press('Escape'); await page.waitForTimeout(150)
  await page.mouse.up(); await page.waitForTimeout(300)
  // Only meaningful if the drag was live when Esc was pressed, which c) shows
  check('d) Esc mid-drag keeps the order, and the release does nothing', slid && same(await order(page), ORIGINAL), await order(page))
}

// e)
await gripDrag(page, 'Slug', -1)
const afterReal = await order(page)
const g0 = await gripOf(page, 'Slug')
await page.mouse.move(g0.x, g0.y); await page.mouse.down()
await page.mouse.move(g0.x, g0.y + 8, { steps: 4 }); await page.mouse.move(g0.x, g0.y + 2, { steps: 2 }); await page.mouse.up(); await page.waitForTimeout(300)
check('e) a drag that ends on its own slot changes nothing', same(await order(page), afterReal) && same(afterReal, ['Title', 'Author', 'Slug', 'Body']), { afterReal, now: await order(page) })
await page.keyboard.press('ControlOrMeta+z'); await page.waitForTimeout(400)
check('e) ...and records no undo step: undo reverts the reorder before it', same(await order(page), ORIGINAL), await order(page))

// f)
{
  const before = await page.locator(POST).boundingBox()
  const body = await page.locator(`${POST} [data-field-row]`, { hasText: 'Body' }).locator('span.flex-1').boundingBox()
  await page.mouse.move(body.x + body.width / 2, body.y + body.height / 2); await page.mouse.down()
  await page.mouse.move(body.x + body.width / 2 + 90, body.y + body.height / 2 + 70, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(300)
  const after = await page.locator(POST).boundingBox()
  check('f) a press-drag on a row body moves the card', after.x - before.x > 40 && after.y - before.y > 30, { before, after })
  check('f) ...and leaves the field order alone', same(await order(page), ORIGINAL), await order(page))
}

// g)
await gripDrag(page, 'Author', 2)
check('g) Author moved to the bottom', same(await order(page), ['Title', 'Body', 'Slug', 'Author']), await order(page))
await page.waitForTimeout(300)
const arrow = await page.evaluate(() => {
  const path = document.querySelector('.react-flow__edge path.react-flow__edge-path')
  const handle = document.querySelector('.react-flow__node[data-id="post"] [data-handleid="field-author"]')
  if (!path || !handle) return null
  const p = path.getPointAtLength(0).matrixTransform(path.getScreenCTM())
  const r = handle.getBoundingClientRect()
  return { start: p.y, handle: r.top + r.height / 2 }
})
check('g) the arrow leaves from the field\'s new row', arrow && Math.abs(arrow.start - arrow.handle) < 8, arrow)

// h)
await page.waitForTimeout(800) // past the save debounce
await page.reload(); await page.waitForSelector(CANVAS); await page.waitForTimeout(1500)
check('h) the new order survives a reload', same(await order(page), ['Title', 'Body', 'Slug', 'Author']), await order(page))

// i)
{
  const before = await selectedIds(page)
  const g = await gripOf(page, 'Title')
  const h = await rowHeight(page)
  await page.keyboard.down('Shift')
  await page.mouse.move(g.x, g.y); await page.mouse.down()
  await page.mouse.move(g.x + 40, g.y + h, { steps: 6 }); await page.waitForTimeout(150)
  const boxDrawn = await page.locator('.react-flow__selection').count()
  await page.mouse.up(); await page.keyboard.up('Shift'); await page.waitForTimeout(300)
  check('i) a Shift-press and drag on a grip draws no selection box', boxDrawn === 0 && same(await selectedIds(page), before), { boxDrawn, before, after: await selectedIds(page) })
  check('i) ...and the field still reorders', same(await order(page), ['Body', 'Title', 'Slug', 'Author']), await order(page))
}

// j)
{
  const rowText = (id, name) => page.locator(`.react-flow__node[data-id="${id}"] [data-field-row]`, { hasText: name }).locator('span.flex-1').first()
  const centre = async (loc) => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }
  const sb = await centre(rowText('post', 'Slug'))
  await page.mouse.click(sb.x, sb.y); await page.waitForTimeout(200)
  const nb = await centre(rowText('person', 'Name'))
  await page.keyboard.down('Shift'); await page.mouse.click(nb.x, nb.y); await page.keyboard.up('Shift'); await page.waitForTimeout(250)
  const picked = await selectedIds(page)
  const before = { post: await page.locator(POST).boundingBox(), person: await page.locator('.react-flow__node[data-id="person"]').boundingBox() }
  const from = await centre(rowText('post', 'Slug'))
  await page.mouse.move(from.x, from.y); await page.mouse.down()
  await page.mouse.move(from.x + 80, from.y + 60, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(300)
  const after = { post: await page.locator(POST).boundingBox(), person: await page.locator('.react-flow__node[data-id="person"]').boundingBox() }
  const d = (id) => ({ x: after[id].x - before[id].x, y: after[id].y - before[id].y })
  check('j) both cards are selected', same(picked, ['person', 'post']), picked)
  check('j) a row-body drag on a selected card moves the whole selection', d('post').x > 40 && Math.abs(d('post').x - d('person').x) < 1 && Math.abs(d('post').y - d('person').y) < 1, { post: d('post'), person: d('person') })
  check('j) ...and leaves the order alone', same(await order(page), ['Body', 'Title', 'Slug', 'Author']), await order(page))
}

// k)
const zoom = () => page.evaluate(() => Number(document.querySelector('.react-flow__viewport').style.transform.match(/scale\(([\d.]+)\)/)[1]))
for (let i = 0; i < 12 && (await zoom()) > 0.55; i++) { await page.keyboard.press('ControlOrMeta+-'); await page.waitForTimeout(250) }
const z = await zoom()
await gripDrag(page, 'Title', 1)
check(`k) at zoom ${z.toFixed(2)} a one-row grip drag moves Title down by one`, z <= 0.6 && same(await order(page), ['Body', 'Slug', 'Title', 'Author']), { z, order: await order(page) })

// l) no mouse at all in this context: a tap selects, then a touch drag on the grip
const { context: touchCtx, page: tp } = await openApp(browser, base, { hasTouch: true })
await seed(tp)
check('l) the touch context reports a touchscreen', await tp.evaluate(() => navigator.maxTouchPoints > 0))
{
  const titleRow = tp.locator(`${POST} [data-field-row]`, { hasText: 'Title' }).first()
  const gripOpacity = () => titleRow.locator('[data-grip]').evaluate((el) => Number(getComputedStyle(el).opacity))
  const coarse = await tp.evaluate(() => matchMedia('(pointer: coarse)').matches)
  if (coarse) check('l) on a coarse pointer the grip shows before anything is selected', (await gripOpacity()) > 0, await gripOpacity())
  else console.log('info: this browser does not report (pointer: coarse); the coarse-pointer grip style is not exercised here')
  const name = await titleRow.locator('span.flex-1').boundingBox()
  await tp.touchscreen.tap(name.x + name.width / 2, name.y + name.height / 2); await tp.waitForTimeout(300)
  check('l) a tap on a row selects its card', same(await selectedIds(tp), ['post']), await selectedIds(tp))
  // A tap also fires compatibility mouse events, so this shows the grip is visible after a tap, not that it is visible without any hover
  check('l) ...and the tapped card shows the grip', (await gripOpacity()) > 0, await gripOpacity())
  const gb = await titleRow.locator('[data-grip]').boundingBox()
  const g = { x: gb.x + gb.width / 2, y: gb.y + gb.height / 2 }
  check('l) the grip is clear of the field library', await tp.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-grip]'), g))
  const h = await rowHeight(tp)
  const cdp = await touchCtx.newCDPSession(tp)
  const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: g.x, y }] })
  await touch('touchStart', g.y)
  for (let i = 1; i <= 6; i++) { await touch('touchMove', g.y + (h * i) / 6); await tp.waitForTimeout(16) }
  await touch('touchEnd'); await tp.waitForTimeout(300)
  check('l) a touch drag on the grip moves Title down by one', same(await order(tp), ['Author', 'Title', 'Body', 'Slug']), await order(tp))
}

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
