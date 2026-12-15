#!/usr/bin/env node
/**
 * End-to-end proof of comparing content types as a matrix, two or more.
 *
 * Hero, Landing Page and Advertisement are seeded so that Internal Name and
 * Title are in all three, Description and Content in two, four fields in one
 * only, and everything in Advertisement is also in Hero. Then:
 *   a) box-selecting the three offers Compare in the toolbar
 *   b) Compare opens the matrix: three column headers,
 *      the in-all / in-some / in-one bands with the right rows, the right
 *      number of filled cells, and the subset callout
 *   c) Escape closes it; a click on empty canvas closes it too
 *   d) two selected types open the same matrix: two columns, "In both" and
 *      "In one only" bands, a headline counting each side, the same
 *      required-only wording; Cmd-click on two headers compares nothing
 *   e) a fuzzy match is marked ≈ with a tooltip, a type disagreement says
 *      what differs inline and spells it out per type in the tooltip; types
 *      with the same fields are named together once
 *   f) a compared card stays editable: double-clicking one of its fields
 *      opens the editor even though the cards were box-selected
 *   g) deleting one of three compared cards leaves the other two compared,
 *      and undoing the delete brings back the third column
 *
 * Usage, against a PRODUCTION build (dev mode double-runs effects):
 *   npm run build && PORT=3123 npm run start &
 *   node scripts/e2e/compare-matrix.mjs            # defaults to http://localhost:3123
 *   node scripts/e2e/compare-matrix.mjs http://localhost:3000
 *
 * Needs Google Chrome installed (launched through playwright-core's `chrome`
 * channel) and APP_PASSWORD in .env.local. Exits non-zero on any failure.
 */
import { launch, openApp } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:3123'
const CANVAS = '[data-tour="canvas"]'
const TOOLBAR = '[data-testid="selection-toolbar"]'
const MATRIX = '[data-testid="compare-matrix"]'

const fails = []
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra !== undefined ? `  [${JSON.stringify(extra)}]` : ''}`)
  if (!cond) fails.push(name)
}

const browser = await launch()
const { page } = await openApp(browser, base)
page.on('pageerror', (e) => console.log('   pageerror', String(e.message ?? e).slice(0, 120)))

await page.evaluate(() => {
  const id = 'cmp'
  let n = 0
  const f = (name, type = 'text', extra = {}) => ({ id: `f${++n}`, name, type, required: false, isArray: false, ...extra })
  const ct = (id, label, x, y, fields) => ({ id, type: 'contentType', position: { x, y }, data: { label, fields } })
  localStorage.clear()
  localStorage.setItem('cm-workshop-projects', JSON.stringify([{ id, name: 'Compare', updatedAt: 1 }]))
  localStorage.setItem(`cm-workshop-project-${id}`, JSON.stringify({ nodes: [
    ct('hero', 'Hero', 0, 0, [f('Internal Name'), f('Title', 'text', { required: true }), f('Description', 'richText'), f('Content', 'reference'), f('Hero Image', 'media'), f('CTA')]),
    ct('landing', 'Landing Page', 400, 0, [f('Internal Name'), f('Title'), f('Slug'), f('Hero Banner', 'reference')]),
    ct('advert', 'Advertisement', 800, 0, [f('Internal Name'), f('Title'), f('Description', 'richText'), f('Content', 'reference')]),
    ct('authors', 'Author Box', 0, 500, [f('author'), f('bio')]),
    ct('bylines', 'Byline', 400, 500, [f('authorRef', 'reference'), f('bio')]),
    ct('credits', 'Credit', 800, 500, [f('Author_Ref'), f('bio')]),
  ], edges: [] }))
  localStorage.setItem('cm-workshop-current', id)
  localStorage.setItem('cm-workshop-tour-seen', '1')
  localStorage.setItem('cm-workshop-nav-hint-seen', '1')
})
await page.goto(base + '/'); await page.waitForSelector(CANVAS); await page.waitForTimeout(1500)

const box = (sel) => page.locator(sel).first().boundingBox()
const node = (id) => `.react-flow__node[data-id="${id}"]`
const cv = await box(CANVAS)
const empty = { x: cv.x + cv.width * 0.5, y: cv.y + cv.height * 0.45 }
const selectRow = async (ids) => {
  const boxes = await Promise.all(ids.map((id) => box(node(id))))
  const left = Math.min(...boxes.map((b) => b.x)), right = Math.max(...boxes.map((b) => b.x + b.width))
  const top = Math.min(...boxes.map((b) => b.y)), bottom = Math.max(...boxes.map((b) => b.y + b.height))
  await page.mouse.move(left - 30, top - 30); await page.mouse.down(); await page.mouse.move(right + 30, bottom + 30, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(300)
}
const compareBtn = page.locator(`${TOOLBAR} button:has-text("Compare")`)
const bandRows = (bandTitle) => page.evaluate((t) => {
  const grid = document.querySelector('[data-testid="compare-matrix"] .grid')
  if (!grid) return null
  const cells = [...grid.children]
  const start = cells.findIndex((c) => c.textContent?.trim().toLowerCase() === t.toLowerCase())
  if (start < 0) return []
  const cols = Number(getComputedStyle(grid).gridTemplateColumns.split(' ').length)
  const rows = []
  for (let i = start + 1; i < cells.length; i += cols) {
    if (cells[i].style.gridColumn) break
    rows.push(cells[i].querySelector('span')?.textContent ?? cells[i].textContent) // the name span; the title carries differences too
  }
  return rows
}, bandTitle)

// a)
await selectRow(['hero', 'landing', 'advert'])
check('a) three content types selected offer Compare', (await compareBtn.count()) === 1)

// b)
await compareBtn.click(); await page.waitForTimeout(400)
check('b) the matrix opens', (await page.locator(MATRIX).count()) === 1)
const headers = await page.evaluate(() => [...document.querySelectorAll('[data-testid="compare-matrix"] .grid > div')].slice(1, 4).map((d) => d.textContent))
check('b) three column headers in selection order', JSON.stringify(headers) === JSON.stringify(['Hero', 'Landing Page', 'Advertisement']), headers)
check('b) in-all band: Internal Name, Title', JSON.stringify(await bandRows('In all 3')) === JSON.stringify(['Internal Name', 'Title']), await bandRows('In all 3'))
check('b) in-some band: Description, Content', JSON.stringify(await bandRows('In some')) === JSON.stringify(['Description', 'Content']), await bandRows('In some'))
check('b) in-one band: the four singletons', JSON.stringify((await bandRows('In one only')).slice().sort()) === JSON.stringify(['CTA', 'Hero Banner', 'Hero Image', 'Slug']), await bandRows('In one only'))
const filled = await page.locator('[data-testid="compare-cell-has"]').count()
check('b) 14 filled cells (6 + 4 + 4 fields)', filled === 14, filled)
const subset = await page.locator('[data-testid="compare-subset"]').allTextContents()
check('b) the subset callout names Advertisement within Hero', subset.length === 1 && /Everything in Advertisement is also in Hero/.test(subset[0]), subset)
const titleDiffers = await page.evaluate(() => { const grid = document.querySelector('[data-testid="compare-matrix"] .grid'); const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length; const cell = [...grid.children].slice(cols).find((c) => /^Title/.test(c.getAttribute('title') ?? '')); return { text: cell?.querySelector('[data-testid="compare-differs"]')?.textContent, title: cell?.getAttribute('title') } })
check('b) a required-only difference reads "differs: required in Hero only"', titleDiffers.text === 'differs: required in Hero only' && /Title: required in Hero only/.test(titleDiffers.title ?? ''), titleDiffers)

// c)
await page.keyboard.press('Escape'); await page.waitForTimeout(300)
check('c) Escape closes the matrix', (await page.locator(MATRIX).count()) === 0)
await selectRow(['hero', 'landing', 'advert']); await compareBtn.click(); await page.waitForTimeout(400)
await page.mouse.click(empty.x, empty.y); await page.waitForTimeout(300)
check('c) a click on empty canvas closes it too', (await page.locator(MATRIX).count()) === 0)

// d)
await selectRow(['hero', 'landing']); await compareBtn.click(); await page.waitForTimeout(400)
const headers2 = await page.evaluate(() => [...document.querySelectorAll('[data-testid="compare-matrix"] .grid > div')].slice(1, 3).map((d) => d.textContent))
check('d) two types open the matrix with two columns', (await page.locator(MATRIX).count()) === 1 && JSON.stringify(headers2) === JSON.stringify(['Hero', 'Landing Page']), headers2)
check('d) in-both band: Internal Name, Title', JSON.stringify(await bandRows('In both')) === JSON.stringify(['Internal Name', 'Title']), await bandRows('In both'))
check('d) in-one band: the six fields only one side has', JSON.stringify((await bandRows('In one only')).slice().sort()) === JSON.stringify(['CTA', 'Content', 'Description', 'Hero Banner', 'Hero Image', 'Slug']), await bandRows('In one only'))
check('d) there is no in-some band for two', (await bandRows('In some')).length === 0)
const summary2 = await page.locator('[data-testid="compare-summary"]').textContent()
check('d) the headline counts each side', /^2 fields in both \(1 differing\), 4 only in Hero, 2 only in Landing Page\./.test(summary2 ?? ''), summary2)
const differs2 = await page.locator('[data-testid="compare-differs"]').allTextContents()
check('d) the required difference is worded as for three', differs2.length === 1 && differs2[0] === 'differs: required in Hero only', differs2)
await page.keyboard.press('Escape'); await page.mouse.click(empty.x, empty.y); await page.waitForTimeout(200)
for (const id of ['hero', 'landing']) {
  const h = await box(`${node(id)} div.rounded-t-lg`)
  await page.keyboard.down('ControlOrMeta'); await page.mouse.click(h.x + h.width / 2, h.y + h.height / 2); await page.keyboard.up('ControlOrMeta'); await page.waitForTimeout(250)
}
check('d) Cmd-click on two headers compares nothing', (await page.locator(MATRIX).count()) === 0)
await page.keyboard.press('Escape'); await page.mouse.click(empty.x, empty.y); await page.waitForTimeout(200)

// e)
await selectRow(['authors', 'bylines', 'credits']); await compareBtn.click(); await page.waitForTimeout(400)
const rowsAll = await bandRows('In all 3')
check('e) author / authorRef / Author_Ref group as one row, bio as another', rowsAll.length === 2, rowsAll)
// Skip the header cells (one blank plus one per column) so a column label does not match
const authorRow = await page.evaluate(() => { const grid = document.querySelector('[data-testid="compare-matrix"] .grid'); const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length; const cell = [...grid.children].slice(cols).find((c) => /^author/i.test(c.getAttribute('title') ?? '')); return cell?.textContent ?? '' })
check('e) the fuzzy row is marked and says what differs inline', /≈/.test(authorRow) && /differs: Text \/ Reference/.test(authorRow), authorRow)
const authorTitles = await page.evaluate(() => { const grid = document.querySelector('[data-testid="compare-matrix"] .grid'); const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length; const cell = [...grid.children].slice(cols).find((c) => /^author/i.test(c.getAttribute('title') ?? '')); return { row: cell?.getAttribute('title'), approx: cell?.querySelector('span[title]')?.getAttribute('title') } })
check('e) the row tooltip spells the difference out per type', /Text in Author Box and Credit, Reference in Byline/.test(authorTitles.row ?? ''), authorTitles)
check('e) the ≈ marker explains itself', authorTitles.approx === 'Names matched approximately', authorTitles)
const identical = await page.locator('[data-testid="compare-identical"]').allTextContents()
check('e) three types with the same fields are named together once, no subset lines', identical.length === 1 && /Author Box, Byline and Credit have the same fields/.test(identical[0]) && (await page.locator('[data-testid="compare-subset"]').count()) === 0, identical)

// f) box-selected and compared, a field is still editable
await page.keyboard.press('Escape'); await page.waitForTimeout(200)
await selectRow(['hero', 'landing', 'advert']); await compareBtn.click(); await page.waitForTimeout(400)
const slug = await box(`${node('landing')} :text("Slug")`)
await page.mouse.dblclick(slug.x + slug.width / 2, slug.y + slug.height / 2); await page.waitForTimeout(300)
check('f) double-clicking a field on a compared card opens its editor', (await page.locator(`${node('landing')} input`).count()) >= 1 && (await page.locator(MATRIX).count()) === 1)
await page.keyboard.press('Escape'); await page.waitForTimeout(200); await page.keyboard.press('Escape'); await page.waitForTimeout(200)

// g) delete a compared card: the comparison closes and stays closed through undo
await selectRow(['hero', 'landing', 'advert']); await compareBtn.click(); await page.waitForTimeout(400)
const hb = await box(`${node('advert')} div.rounded-t-lg`)
await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await page.waitForTimeout(200)
await page.locator(`${node('advert')} [title="Delete content type"]`).click({ force: true }); await page.waitForTimeout(300)
const confirm = page.locator('button:has-text("Delete")').last()
if (await confirm.count()) { await confirm.click(); await page.waitForTimeout(300) }
const columnCount = () => page.evaluate(() => { const grid = document.querySelector('[data-testid="compare-matrix"] .grid'); return grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length - 1 : 0 })
check('g) deleting one of three compared cards leaves the other two compared', (await page.locator(node('advert')).count()) === 0 && (await columnCount()) === 2, await columnCount())
await page.keyboard.press('Meta+z'); await page.waitForTimeout(500)
check('g) undo brings the card back as the third column', (await page.locator(node('advert')).count()) === 1 && (await columnCount()) === 3, await columnCount())

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
