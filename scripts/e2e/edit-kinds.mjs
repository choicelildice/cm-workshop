#!/usr/bin/env node
/**
 * End-to-end proof of Edit kinds… at the foot of the selection toolbar's Set
 * kind menu.
 *
 *   a) with a content type selected, the toolbar's Kind menu ends with Edit
 *      kinds…, below the kinds and None
 *   b) Edit kinds… closes the menu and opens the Kinds settings
 *   c) a kind renamed there shows under its new name in the Set kind menu
 *   d) ...and in Arrange > By kind
 *   e) the stored board is unchanged by all of it
 *
 * Usage, against a PRODUCTION build (dev mode double-runs effects):
 *   npm run build && PORT=3124 npm run start &
 *   node scripts/e2e/edit-kinds.mjs            # defaults to http://localhost:3124
 *
 * Needs Google Chrome installed (launched through playwright-core's `chrome`
 * channel) and APP_PASSWORD in .env.local, or a server started with
 * ALLOW_NO_PASSWORD=1 and no code. Exits non-zero on any failure.
 */
import { launch, openApp } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:3124'
const CANVAS = '[data-tour="canvas"]'
const TOOLBAR = '[data-testid="selection-toolbar"]'
const ID = 'edit-kinds'
const browser = await launch()
const { page } = await openApp(browser, base)
page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 200)))
const fails = []
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra !== undefined ? `  [${JSON.stringify(extra)}]` : ''}`)
  if (!cond) fails.push(name)
}
await page.evaluate((id) => {
  localStorage.setItem('cm-workshop-projects', JSON.stringify([{ id, name: 'Edit kinds', updatedAt: 1 }]))
  localStorage.setItem(`cm-workshop-project-${id}`, JSON.stringify({ nodes: [
    { id: 'post', type: 'contentType', position: { x: 0, y: 0 }, data: { label: 'Post', fields: [] } },
  ], edges: [] }))
  localStorage.setItem('cm-workshop-current', id)
  localStorage.setItem('cm-workshop-tour-seen', '1')
  localStorage.setItem('cm-workshop-nav-hint-seen', '1')
  localStorage.setItem('cm-workshop-cards-hint-seen', '1')
}, ID)
await page.goto(base + '/'); await page.waitForSelector(CANVAS); await page.waitForTimeout(1500)

const stored = () => page.evaluate((id) => localStorage.getItem(`cm-workshop-project-${id}`), ID)
const baseline = await stored()
const select = async () => {
  const b = await page.locator('.react-flow__node[data-id="post"]').boundingBox()
  await page.mouse.click(b.x + b.width / 2, b.y + 12); await page.waitForTimeout(250)
}
const openKindMenu = async () => { await page.locator(`${TOOLBAR} button:has-text("Kind")`).first().click(); await page.waitForTimeout(150) }
/** The Kind menu's rows, top to bottom. */
const kindRows = () => page.locator(`${TOOLBAR} .absolute button`).evaluateAll((els) => els.map((e) => e.textContent.trim()))

// a) where Edit kinds… sits
await select()
await openKindMenu()
let rows = await kindRows()
check('a) the Kind menu lists the kinds, None, then Edit kinds… last', JSON.stringify(rows) === JSON.stringify(['Topic', 'Assembly', 'Config', 'None', 'Edit kinds…']), rows)

// b) it opens the Kinds settings
await page.locator(`${TOOLBAR} button:has-text("Edit kinds")`).click(); await page.waitForTimeout(300)
check('b) Edit kinds… opens the Kinds settings', (await page.locator('text=Content Type Kinds').count()) === 1)
check('b) ...and closes the Kind menu', (await page.locator(`${TOOLBAR} button:has-text("Edit kinds")`).count()) === 0)

// c) a rename shows in Set kind
await page.locator('input[value="Assembly"]').fill('Building block'); await page.waitForTimeout(100)
await page.locator('button:has-text("Done")').click(); await page.waitForTimeout(300)
check('c) Done closes the Kinds settings', (await page.locator('text=Content Type Kinds').count()) === 0)
await select()
await openKindMenu()
rows = await kindRows()
check('c) the Set kind menu shows the new name in place of the old', JSON.stringify(rows) === JSON.stringify(['Topic', 'Building block', 'Config', 'None', 'Edit kinds…']), rows)
await page.keyboard.press('Escape'); await page.waitForTimeout(150)

// d) ...and Arrange > By kind
await page.locator('button[data-tour="arrange"]').click(); await page.waitForTimeout(150)
const byKind = await page.locator('button:has-text("By kind")').textContent()
check('d) Arrange > By kind names the renamed kind', byKind.includes('Topic / Building block / Config'), byKind)
await page.locator(CANVAS).click({ position: { x: 700, y: 600 } }); await page.waitForTimeout(400)

// e) nothing about the board changed
check('e) the stored board is unchanged', (await stored()) === baseline)

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
