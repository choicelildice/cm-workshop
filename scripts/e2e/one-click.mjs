#!/usr/bin/env node
/**
 * End-to-end proof of the one click model: a click on a card selects it, and
 * only the → arrow, the connect dot and the toolbar do anything else.
 *
 * Post has Title (text), Author (a reference to Person), Topic (a reference
 * to Tag) and Related (a reference with no arrow yet). Page's Hero references
 * Post. Then:
 *   a) a plain click on Post's header, on its text row and on its reference
 *      row gives the same result: Post is selected and nothing is dimmed
 *   b) on each of the three, Shift-click, Cmd-click and Ctrl-click add Post
 *      to the selection and a second one removes it
 *   c) a click on Author's → traces it without selecting anything, and a
 *      Shift-click on Topic's → shows both fields in the legend
 *   d) Esc clears the trace, and so does a click on empty canvas
 *   e) the toolbar offers Referenced by for one selected type, not for two;
 *      it shows the incoming legend for Post and fades what doesn't
 *      reference it
 *   f) a double-click on the header renames with nothing dimmed, and a
 *      double-click on a row opens the field editor with nothing dimmed
 *   g) a plain click on one card of a selection of two narrows to it, and a
 *      row-body drag on one of them moves both and keeps both selected
 *   h) the connect dot and the → are separate targets: a press-drag from the
 *      dot's outer ring, 7 card pixels from its centre, draws a relationship,
 *      and a click on → traces and starts no connection
 *   i) a user past the tour sees the one-time "Cards changed" notice after
 *      the navigation notice, never with it; dismissed, it stays away
 *
 * Usage, against a PRODUCTION build (dev mode double-runs effects):
 *   npm run build && PORT=3124 npm run start &
 *   node scripts/e2e/one-click.mjs http://localhost:3124
 *
 * Needs Google Chrome; logs in with APP_PASSWORD when the server asks (see
 * lib.mjs). Exits non-zero on any failure.
 */
import { launch, openApp } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:3123'
const CANVAS = '[data-tour="canvas"]'
const TOOLBAR = '[data-testid="selection-toolbar"]'
const fails = []
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra !== undefined ? `  [${JSON.stringify(extra)}]` : ''}`)
  if (!cond) fails.push(name)
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

async function seed(page, { navSeen = true, cardsSeen = true } = {}) {
  await page.evaluate(({ navSeen, cardsSeen }) => {
    const f = (id, name, type = 'text') => ({ id, name, type, required: false, isArray: false })
    const edge = (id, source, target, field) => ({ id, source, target, sourceHandle: `field-${field}`, style: { stroke: '#0891B2', strokeWidth: 2 } })
    localStorage.clear()
    localStorage.setItem('cm-workshop-projects', JSON.stringify([{ id: 'oc', name: 'One click', updatedAt: 1 }]))
    localStorage.setItem('cm-workshop-project-oc', JSON.stringify({ nodes: [
      // Spacer sits at the far left, where the field library floats over the board
      { id: 'spacer', type: 'contentType', position: { x: -450, y: 0 }, data: { label: 'Spacer', fields: [] } },
      { id: 'page', type: 'contentType', position: { x: 0, y: 0 }, data: { label: 'Page', fields: [f('hero', 'Hero', 'reference')] } },
      { id: 'post', type: 'contentType', position: { x: 330, y: 0 }, data: { label: 'Post', fields: [f('title', 'Title'), f('author', 'Author', 'reference'), f('topic', 'Topic', 'reference'), f('related', 'Related', 'reference')] } },
      { id: 'person', type: 'contentType', position: { x: 700, y: -60 }, data: { label: 'Person', fields: [f('name', 'Name')] } },
      { id: 'tag', type: 'contentType', position: { x: 700, y: 120 }, data: { label: 'Tag', fields: [f('label', 'Label')] } },
      { id: 'extra', type: 'contentType', position: { x: 700, y: 300 }, data: { label: 'Extra', fields: [f('note', 'Note')] } },
    ], edges: [edge('e1', 'post', 'person', 'author'), edge('e2', 'post', 'tag', 'topic'), edge('e3', 'page', 'post', 'hero')] }))
    localStorage.setItem('cm-workshop-current', 'oc')
    localStorage.setItem('cm-workshop-tour-seen', '1')
    if (navSeen) localStorage.setItem('cm-workshop-nav-hint-seen', '1')
    if (cardsSeen) localStorage.setItem('cm-workshop-cards-hint-seen', '1')
  }, { navSeen, cardsSeen })
  await page.goto(base + '/'); await page.waitForSelector(CANVAS); await page.waitForTimeout(1200)
}

const node = (id) => `.react-flow__node[data-id="${id}"]`
const row = (id, name) => `${node(id)} [data-field-row]:has-text("${name}")`
const selectedIds = (page) => page.evaluate(() => [...document.querySelectorAll('.react-flow__node.selected')].map((n) => n.dataset.id).sort())
const dimmedIds = (page) => page.evaluate(() => [...document.querySelectorAll('.react-flow__node')].filter((n) => n.style.opacity === '0.3').map((n) => n.dataset.id).sort())
/** The field-trace legend's rows as "Card.field", or [] when no trace is showing. */
const traceLegend = (page) => page.evaluate(() => {
  const title = [...document.querySelectorAll('p')].find((p) => p.textContent === 'Tracing')
  return title ? [...title.parentElement.parentElement.querySelectorAll('.space-y-1 > div .truncate')].map((s) => s.textContent) : []
})
const incomingLegend = (page) => page.locator('text=References to').count()
const zoom = (page) => page.evaluate(() => Number(document.querySelector('.react-flow__viewport').style.transform.match(/scale\(([\d.]+)\)/)[1]))
const centre = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
/** True when the topmost element at the point is inside `sel`, so a press there reaches it. */
const topmostIn = (page, p, sel) => page.evaluate(({ p, sel }) => !!document.elementFromPoint(p.x, p.y)?.closest(sel), { p, sel })

const browser = await launch()
const { context, page } = await openApp(browser, base)
page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 200)))
await seed(page)

const cv = await page.locator(CANVAS).boundingBox()
const empty = { x: cv.x + cv.width * 0.5, y: cv.y + cv.height * 0.85 }
const clickEmpty = async () => { await page.mouse.click(empty.x, empty.y); await page.waitForTimeout(250) }
const clickAt = async (p, modifier) => {
  if (modifier) await page.keyboard.down(modifier)
  await page.mouse.click(p.x, p.y)
  if (modifier) await page.keyboard.up(modifier)
  await page.waitForTimeout(250)
}

check('seed: six cards and three arrows', (await page.locator('.react-flow__node').count()) === 6 && (await page.locator('.react-flow__edge').count()) === 3)
check('seed: empty canvas point is clear of cards', await topmostIn(page, empty, '.react-flow__pane'))

// The three regions of Post that a click lands on
const regions = async () => {
  const header = await page.locator(`${node('post')} .rounded-t-lg`).boundingBox()
  const text = await page.locator(`${row('post', 'Title')} span.flex-1`).boundingBox()
  const ref = await page.locator(`${row('post', 'Author')} span.flex-1`).boundingBox()
  return { header: { x: header.x + 30, y: centre(header).y }, 'text row': centre(text), 'reference row': centre(ref) }
}

// a) a plain click anywhere selects, with nothing dimmed
for (const [name, p] of Object.entries(await regions())) {
  await clickEmpty()
  check(`a) the ${name} is the topmost element at its click point`, await topmostIn(page, p, node('post')))
  await clickAt(p)
  const sel = await selectedIds(page), dim = await dimmedIds(page)
  check(`a) a plain click on the ${name} selects Post and dims nothing`, same(sel, ['post']) && dim.length === 0 && (await traceLegend(page)).length === 0 && (await incomingLegend(page)) === 0, { sel, dim })
}

// b) each modifier adds and removes, on each region
const pageHeader = centre(await page.locator(`${node('page')} .rounded-t-lg`).boundingBox())
for (const key of ['Shift', 'Meta', 'Control']) {
  for (const [name, p] of Object.entries(await regions())) {
    await clickEmpty(); await clickAt(pageHeader)
    await clickAt(p, key)
    const added = await selectedIds(page)
    await clickAt(p, key)
    const removed = await selectedIds(page)
    check(`b) ${key}-click on the ${name} adds Post, and again removes it`, same(added, ['page', 'post']) && same(removed, ['page']) && (await dimmedIds(page)).length === 0, { added, removed })
  }
}

// c) the arrow traces; Shift adds a second field
await clickEmpty()
const arrow = (field) => page.locator(`${row('post', field)} [data-trace-arrow]`)
await arrow('Author').click(); await page.waitForTimeout(250)
let legend = await traceLegend(page)
check('c) a click on Author’s → traces it', same(legend, ['Post.Author']), legend)
check('c) ...fading the cards it doesn’t reach', same(await dimmedIds(page), ['extra', 'page', 'spacer', 'tag']), await dimmedIds(page))
check('c) ...and selects nothing', (await selectedIds(page)).length === 0, await selectedIds(page))
await arrow('Topic').click({ modifiers: ['Shift'] }); await page.waitForTimeout(250)
legend = await traceLegend(page)
check('c) a Shift-click on Topic’s → shows both fields in the legend', same(legend, ['Post.Author', 'Post.Topic']), legend)
check('c) ...and still selects nothing', (await selectedIds(page)).length === 0, await selectedIds(page))

// d) Esc and an empty-canvas click each end it
await page.keyboard.press('Escape'); await page.waitForTimeout(250)
check('d) Esc clears the trace', (await traceLegend(page)).length === 0 && (await dimmedIds(page)).length === 0)
await arrow('Author').click(); await page.waitForTimeout(250)
await clickEmpty()
check('d) a click on empty canvas clears the trace', (await traceLegend(page)).length === 0 && (await dimmedIds(page)).length === 0)

// e) Referenced by, for exactly one type
const refBy = page.locator(`${TOOLBAR} button:has-text("Referenced by")`)
const { header: postHeader } = await regions()
await clickAt(postHeader)
check('e) the toolbar offers Referenced by for one selected type', (await refBy.count()) === 1)
await refBy.click(); await page.waitForTimeout(250)
const incomingTitle = await page.evaluate(() => [...document.querySelectorAll('p')].find((p) => p.textContent.startsWith('References to'))?.textContent ?? null)
check('e) Referenced by shows the incoming legend for Post', incomingTitle?.replace(/\s+/g, ' ').trim() === 'References to Post', incomingTitle)
check('e) ...fading the cards that don’t reference Post', same(await dimmedIds(page), ['extra', 'person', 'spacer', 'tag']), await dimmedIds(page))
check('e) ...with the button marked on', (await refBy.getAttribute('aria-pressed')) === 'true')
await page.keyboard.press('Escape'); await page.waitForTimeout(250)
check('e) Esc ends it', (await incomingLegend(page)) === 0 && (await dimmedIds(page)).length === 0)
await clickAt(pageHeader); await clickAt(postHeader, 'Shift')
check('e) no Referenced by for two selected types', same(await selectedIds(page), ['page', 'post']) && (await refBy.count()) === 0)

// f) double-clicks edit, with nothing dimmed
await clickEmpty()
const title = await page.locator(`${node('post')} .rounded-t-lg span.flex-1`).boundingBox()
await page.mouse.dblclick(title.x + 10, centre(title).y); await page.waitForTimeout(300)
const renameInput = page.locator(`${node('post')} .rounded-t-lg input`)
check('f) a double-click on the header title opens the rename input', (await renameInput.count()) === 1)
check('f) ...with nothing dimmed and no legend', (await dimmedIds(page)).length === 0 && (await incomingLegend(page)) === 0, await dimmedIds(page))
await renameInput.fill('Article'); await page.keyboard.press('Enter'); await page.waitForTimeout(300)
check('f) ...and Enter renames the card', (await page.locator(`${node('post')} .rounded-t-lg`).textContent()).includes('Article'))
await page.mouse.dblclick(...Object.values(centre(await page.locator(`${row('post', 'Title')} span.flex-1`).boundingBox()))); await page.waitForTimeout(300)
const editing = await page.evaluate((sel) => [...document.querySelectorAll(`${sel} input`)].some((i) => i.value === 'Title'), node('post'))
check('f) a double-click on a row opens the field editor with nothing dimmed', editing && (await dimmedIds(page)).length === 0, { editing, dimmed: await dimmedIds(page) })
await page.keyboard.press('Escape'); await page.waitForTimeout(200)

// g) narrowing, and a group drag that doesn't narrow
await clickEmpty(); await clickAt(pageHeader); await clickAt(postHeader, 'Shift')
await clickAt((await regions())['text row'])
check('g) a plain click on one card of two narrows the selection to it', same(await selectedIds(page), ['post']), await selectedIds(page))
await clickEmpty(); await clickAt(pageHeader); await clickAt(postHeader, 'Shift')
const before = { post: await page.locator(node('post')).boundingBox(), page: await page.locator(node('page')).boundingBox() }
const grab = (await regions())['text row']
await page.mouse.move(grab.x, grab.y); await page.mouse.down()
await page.mouse.move(grab.x + 40, grab.y + 60, { steps: 12 }); await page.mouse.up(); await page.waitForTimeout(400)
const after = { post: await page.locator(node('post')).boundingBox(), page: await page.locator(node('page')).boundingBox() }
const moved = (k) => ({ dx: after[k].x - before[k].x, dy: after[k].y - before[k].y })
check('g) a row-body drag on one of two selected cards moves both', Math.abs(moved('post').dy - moved('page').dy) < 1 && moved('post').dy > 30 && Math.abs(moved('post').dx - moved('page').dx) < 1, { post: moved('post'), page: moved('page') })
check('g) ...and keeps both selected', same(await selectedIds(page), ['page', 'post']), await selectedIds(page))
await page.keyboard.press('ControlOrMeta+z'); await page.waitForTimeout(400)

// h) the dot and the → are separate targets
await clickEmpty()
const z = await zoom(page)
const dot = await page.locator(`${node('post')} [data-handleid="field-related"]`).boundingBox()
const ring = await page.locator(`${node('post')} [data-handleid="field-related"] [data-connect-ring]`).boundingBox()
const relArrow = await arrow('Related').boundingBox()
const relRow = await page.locator(row('post', 'Related')).boundingBox()
const card = (px) => Math.round((px / z) * 10) / 10
console.log(`      zoom ${z.toFixed(2)}; in card pixels: dot ${card(dot.width)}, ring ${card(ring.width)}, ring spans ${card(ring.x - (relRow.x + relRow.width))}..${card(ring.x + ring.width - (relRow.x + relRow.width))} past the row's edge, → ends ${card(relRow.x + relRow.width - (relArrow.x + relArrow.width))} inside it`)
check('h) the dot is 10 card pixels and its press ring 16', Math.abs(card(dot.width) - 10) < 0.6 && Math.abs(card(ring.width) - 16) < 0.6, { dot: card(dot.width), ring: card(ring.width) })
check('h) the → and the ring don’t overlap', relArrow.x + relArrow.width < ring.x, { arrowRight: relArrow.x + relArrow.width, ringLeft: ring.x })
const dotC = centre(dot)
const outer = { x: dotC.x, y: dotC.y - 7 * z }
check('h) 7 card pixels above the dot’s centre is its ring, outside the dot', await topmostIn(page, outer, '[data-connect-ring]') && outer.y < dot.y, { outer, dotTop: dot.y })
const edgesBefore = await page.locator('.react-flow__edge').count()
const target = centre(await page.locator(`${node('extra')} .react-flow__handle-left`).boundingBox())
await page.mouse.move(outer.x, outer.y); await page.mouse.down()
await page.mouse.move(target.x, target.y, { steps: 15 }); await page.mouse.up(); await page.waitForTimeout(400)
const newEdge = await page.evaluate(() => {
  const data = JSON.parse(localStorage.getItem('cm-workshop-project-oc'))
  return data.edges.some((e) => e.source === 'post' && e.target === 'extra' && e.sourceHandle === 'field-related')
})
check('h) a press-drag from the ring draws a relationship from Related to Extra', (await page.locator('.react-flow__edge').count()) === edgesBefore + 1 && newEdge, { before: edgesBefore, after: await page.locator('.react-flow__edge').count(), saved: newEdge })
const edgesNow = await page.locator('.react-flow__edge').count()
await page.mouse.move(...Object.values(centre(relArrow))); await page.mouse.down()
const connecting = await page.locator('.react-flow__connectionline').count()
await page.mouse.up(); await page.waitForTimeout(250)
legend = await traceLegend(page)
check('h) a click on Related’s → traces it and starts no connection', same(legend, ['Article.Related']) && connecting === 0 && (await page.locator('.react-flow__edge').count()) === edgesNow, { legend, connecting })
await page.keyboard.press('Escape')

// i) the one-time notice, one per load, after the navigation notice
const CARDS = 'text=Cards changed.'
const NAV = 'text=Moving around has changed'
await seed(page, { cardsSeen: true })
check('i) no notice for a user who has seen both', (await page.locator(CARDS).count()) === 0 && (await page.locator(NAV).count()) === 0)
await seed(page, { navSeen: false, cardsSeen: false })
check('i) a user who has seen neither gets the navigation notice first, alone', (await page.locator(NAV).count()) === 1 && (await page.locator(CARDS).count()) === 0)
await page.locator('[title="Got it"]').click(); await page.waitForTimeout(200)
await page.reload(); await page.waitForSelector(CANVAS); await page.waitForTimeout(1200)
check('i) ...then the Cards changed notice on the next load', (await page.locator(CARDS).count()) === 1 && (await page.locator(NAV).count()) === 0)
await page.locator('[title="Got it"]').click(); await page.waitForTimeout(200)
check('i) dismissed, it goes', (await page.locator(CARDS).count()) === 0)
await page.reload(); await page.waitForSelector(CANVAS); await page.waitForTimeout(1200)
check('i) ...and stays away after a reload', (await page.locator(CARDS).count()) === 0 && (await page.locator(NAV).count()) === 0)

await context.close()
await browser.close()
if (fails.length) {
  console.log(`\n${fails.length} failed`)
  process.exit(1)
}
console.log('\nAll one-click checks passed')
