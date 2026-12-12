#!/usr/bin/env node
/**
 * End-to-end proof of the box-selection rule (lib/box-select).
 *
 * A tall card's bottom sits 60px into the row below, tucked under the card
 * there. Then:
 *   a) a box around the lower card takes only that card, not the tall one
 *      whose hidden sliver it also touches
 *   b) the selection rectangle hugs the lower card
 *   c) a box over a card's header takes it even when it covers little else
 *   d) a box in empty space next to a card takes nothing
 *   e) a box that clips a card below its header by less than a fifth takes
 *      neither the card nor its arrow, so Backspace leaves the arrow alone
 *
 * Usage, against a PRODUCTION build (dev mode double-runs effects):
 *   npm run build && PORT=3123 npm run start &
 *   node scripts/e2e/box-select.mjs            # defaults to http://localhost:3123
 *
 * Needs Google Chrome and APP_PASSWORD in .env.local. Exits non-zero on failure.
 */
import { launch, openApp } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:3123'
const fails = []
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra !== undefined ? `  [${JSON.stringify(extra)}]` : ''}`)
  if (!cond) fails.push(name)
}

const browser = await launch()
const { page } = await openApp(browser, base)
await page.evaluate(() => {
  let n = 0
  const fields = (k) => Array.from({ length: k }, (_, i) => ({ id: 'f' + (++n), name: 'Field ' + i, type: 'text', required: false, isArray: false }))
  localStorage.clear()
  localStorage.setItem('cm-workshop-projects', JSON.stringify([{ id: 'bx', name: 'Box', updatedAt: 1 }]))
  localStorage.setItem('cm-workshop-project-bx', JSON.stringify({ nodes: [
    // ~26 + 20*26 + 24 = 570 tall; the next row starts at 510, so 60px overlap
    { id: 'tall', type: 'contentType', position: { x: 0, y: 0 }, data: { label: 'Tall', fields: fields(20) } },
    { id: 'below', type: 'contentType', position: { x: 0, y: 510 }, data: { label: 'Below', fields: fields(3) } },
    { id: 'side', type: 'contentType', position: { x: 500, y: 510 }, data: { label: 'Side', fields: fields(3) } },
    { id: 'src', type: 'contentType', position: { x: 1000, y: 0 }, data: { label: 'Source', fields: [{ id: 'ref1', name: 'link', type: 'reference', required: false, isArray: false }, ...fields(10)] } },
    { id: 'dst', type: 'contentType', position: { x: 1000, y: 600 }, data: { label: 'Target', fields: fields(2) } },
  ], edges: [{ id: 'e1', source: 'src', target: 'dst', sourceHandle: 'field-ref1', style: { stroke: '#0891B2', strokeWidth: 2 } }] }))
  localStorage.setItem('cm-workshop-current', 'bx'); localStorage.setItem('cm-workshop-tour-seen', '1'); localStorage.setItem('cm-workshop-nav-hint-seen', '1')
})
await page.goto(base + '/'); await page.waitForSelector('[data-tour="canvas"]'); await page.waitForTimeout(1500)

const box = (id) => page.locator(`.react-flow__node[data-id="${id}"]`).boundingBox()
const selected = () => page.evaluate(() => [...document.querySelectorAll('.react-flow__node.selected')].map((n) => n.dataset.id).sort())
const drag = async (x1, y1, x2, y2) => { await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(400) }
const clear = async () => { const c = await page.locator('[data-tour="canvas"]').boundingBox(); await page.mouse.click(c.x + c.width - 60, c.y + 60); await page.waitForTimeout(200) }

// a, b) box around the lower card, starting in empty space to its right
const b = await box('below'), t = await box('tall')
check('setup: the tall card overlaps the lower card', t.y + t.height > b.y + 20, { tallBottom: t.y + t.height, belowTop: b.y })
await drag(b.x + b.width + 30, b.y + b.height + 20, b.x - 20, b.y - 4)
check('a) only the lower card is taken, not the tall card behind it', JSON.stringify(await selected()) === '["below"]', await selected())
const rect = await page.evaluate(() => document.querySelector('.react-flow__nodesselection-rect')?.getBoundingClientRect().toJSON())
check('b) the selection rectangle hugs the lower card', rect && Math.abs(rect.top - b.y) < 3 && Math.abs(rect.height - b.height) < 3, { rect, b })

// c) a small box over the side card's header only
await clear()
const s = await box('side')
await drag(s.x + s.width - 10, s.y + 20, s.x + s.width + 40, s.y - 20)
check('c) a box over a header takes the card', JSON.stringify(await selected()) === '["side"]', await selected())

// d) empty space between cards
await clear()
await drag(b.x + b.width + 20, b.y + 40, s.x - 20, b.y + 80)
check('d) a box in empty space takes nothing', (await selected()).length === 0, await selected())

// e) clip Source well below its header by a thin strip, then Backspace
await clear()
const src = await box('src')
await drag(src.x + src.width + 30, src.y + src.height - 20, src.x + src.width - 30, src.y + src.height - 40)
check('e) a thin clip below the header takes nothing', (await selected()).length === 0, await selected())
const edgeSelected = await page.evaluate(() => document.querySelector('.react-flow__edge.selected') !== null)
check('e) ...and leaves its arrow unselected', edgeSelected === false)
await page.keyboard.press('Backspace'); await page.waitForTimeout(400)
check('e) Backspace leaves the arrow in place', (await page.locator('.react-flow__edge').count()) === 1)

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
