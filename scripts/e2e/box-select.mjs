#!/usr/bin/env node
/**
 * End-to-end proof of the box-selection rule (lib/box-select).
 *
 * Any card the box overlaps is taken, judged from the board's own geometry,
 * and what highlights during the drag is what is selected on release:
 *   a) a box around a card takes it, and the selection rectangle hugs it
 *   b) mid-drag, the card under the box is already highlighted
 *   c) a box clipping a card's corner takes it
 *   d) a box in empty space next to a card takes nothing
 *   e) a box in empty space takes no arrow, so Backspace leaves it
 *   f) a box cancelled mid-drag (pointercancel) leaves clicks selecting cards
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

// a) box around the side card, starting in empty space to its right
const s = await box('side')
await drag(s.x + s.width + 30, s.y + s.height + 20, s.x - 20, s.y - 4)
check('a) the boxed card is taken', JSON.stringify(await selected()) === '["side"]', await selected())
const rect = await page.evaluate(() => document.querySelector('.react-flow__nodesselection-rect')?.getBoundingClientRect().toJSON())
check('a) the selection rectangle hugs it', rect && Math.abs(rect.top - s.y) < 3 && Math.abs(rect.height - s.height) < 3, { rect, s })

// b) highlight during the drag equals the result: stop mid-drag and look
await clear()
await page.mouse.move(s.x + s.width + 30, s.y + s.height + 20); await page.mouse.down()
await page.mouse.move(s.x + s.width - 30, s.y + s.height - 30, { steps: 8 }); await page.waitForTimeout(250)
const during = await selected()
await page.mouse.up(); await page.waitForTimeout(300)
check('b) mid-drag the card is already highlighted, and stays selected on release', JSON.stringify(during) === '["side"]' && JSON.stringify(await selected()) === '["side"]', { during, after: await selected() })

// c) a corner clip
await clear()
await drag(s.x + s.width + 30, s.y + s.height + 30, s.x + s.width - 10, s.y + s.height - 10)
check('c) a box clipping a corner takes the card', JSON.stringify(await selected()) === '["side"]', await selected())

// d, e) empty space between the side card and the arrow's cards
await clear()
const src = await box('src')
await drag(s.x + s.width + 20, s.y - 20, src.x - 20, s.y - 60)
check('d) a box in empty space takes nothing', (await selected()).length === 0, await selected())
await page.keyboard.press('Backspace'); await page.waitForTimeout(400)
check('e) Backspace with nothing selected leaves the arrow', (await page.locator('.react-flow__edge').count()) === 1)

// f) cancel a box mid-drag, then click a card header
await clear()
await page.mouse.move(s.x + s.width + 30, s.y + s.height + 20); await page.mouse.down()
await page.mouse.move(s.x + s.width - 30, s.y + s.height - 30, { steps: 6 }); await page.waitForTimeout(150)
await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1, isPrimary: true })))
await page.mouse.up(); await page.waitForTimeout(200)
await clear()
await page.mouse.click(s.x + s.width / 2, s.y + 10); await page.waitForTimeout(300)
check('f) after a cancelled box, clicking a card still selects it', JSON.stringify(await selected()) === '["side"]', await selected())

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
