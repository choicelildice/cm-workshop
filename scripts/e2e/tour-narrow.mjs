#!/usr/bin/env node
/**
 * End-to-end proof that the tour still points at the right place when the
 * main bar has moved items into More.
 *
 *   c) at 1920 every step spotlights its own item exactly, and none says More
 *   a) at 1512 and 1280 every step with an item spotlights something of
 *      non-zero size inside the window, and its card fits the window
 *   b) at 1210 and 1024 a step whose item is in More spotlights More and
 *      says "(in More at this width)"; every other step spotlights its own
 *      item and says nothing about More
 *   d) resizing during a step moves the spotlight: onto More when its item
 *      goes there, and back when it returns
 *
 * Usage, against a PRODUCTION build (dev mode double-runs effects):
 *   npm run build && PORT=3124 npm run start &
 *   node scripts/e2e/tour-narrow.mjs            # defaults to http://localhost:3124
 *
 * Needs Google Chrome installed (launched through playwright-core's `chrome`
 * channel) and APP_PASSWORD in .env.local, or a server started with
 * ALLOW_NO_PASSWORD=1 and no code. Exits non-zero on any failure.
 */
import { launch, openApp } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:3124'
const CANVAS = '[data-tour="canvas"]'
const HEIGHT = 900
const IN_MORE = '(in More at this width)'
// Each step's item, in tour order (src/lib/tour.ts); null is a centred card
const TARGETS = [null, 'add-type', 'find-type', 'field-library', 'canvas', 'canvas', 'arrange', 'sticky', 'kinds', 'import', 'share', 'export', null]

const browser = await launch()
const { page } = await openApp(browser, base)
page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 200)))
const fails = []
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra !== undefined ? `  [${JSON.stringify(extra)}]` : ''}`)
  if (!cond) fails.push(name)
}
await page.evaluate(() => {
  localStorage.setItem('cm-workshop-tour-seen', '1')
  localStorage.setItem('cm-workshop-nav-hint-seen', '1')
  localStorage.setItem('cm-workshop-cards-hint-seen', '1')
})
await page.setViewportSize({ width: 1920, height: HEIGHT })
await page.goto(base + '/'); await page.waitForSelector(CANVAS); await page.waitForTimeout(1200)

const setWidth = async (width) => { await page.setViewportSize({ width, height: HEIGHT }); await page.waitForTimeout(300) }
const near = (a, b) => !!a && !!b && ['x', 'y', 'width', 'height'].every((k) => Math.abs(a[k] - b[k]) <= 1)
/** The tour as shown now: the spotlit box (the ring less its padding), the card, and where things are. */
const tour = (target) => page.evaluate((target) => {
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return r.width && r.height ? { x: r.x, y: r.y, width: r.width, height: r.height } : null }
  const ring = document.querySelector('[data-testid="tour-ring"]')?.getBoundingClientRect()
  const card = document.querySelector('[data-testid="tour-card"]')
  const more = document.querySelector('[data-tour="more"]')
  return {
    box: ring ? { x: ring.x + 6, y: ring.y + 6, width: ring.width - 12, height: ring.height - 12 } : null,
    card: rect(card),
    text: card?.textContent ?? '',
    own: target ? rect(document.querySelector(`[data-testid="main-bar"] [data-tour="${target}"], [data-tour="${target}"]`)) : null,
    more: rect(more),
    holds: more?.getAttribute('data-more-holds')?.split(' ').filter(Boolean) ?? [],
    w: innerWidth, h: innerHeight,
  }
}, target)
const inside = (r, s) => !!r && r.x >= -1 && r.y >= -1 && r.x + r.width <= s.w + 1 && r.y + r.height <= s.h + 1
/** Opens the tour from the ? and reads every step. */
const walk = async () => {
  await page.locator('button[title="Help and tour"]').click(); await page.waitForTimeout(1200)
  const steps = []
  for (let n = 0; n < TARGETS.length; n++) {
    steps.push(await tour(TARGETS[n]))
    if (n < TARGETS.length - 1) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(250) }
  }
  await page.keyboard.press('Escape'); await page.waitForTimeout(300)
  return steps
}

// c) 1920: every step on its own item, as before
let steps = await walk()
check('c) the tour has the expected number of steps', steps[0].text.includes(`Step 1 of ${TARGETS.length}`), steps[0].text.slice(0, 40))
check('c) 1920: every step with an item spotlights exactly that item', TARGETS.every((t, n) => t === null || near(steps[n].box, steps[n].own)), TARGETS.map((t, n) => [t, steps[n].box, steps[n].own]).filter(([t, b, o]) => t && !near(b, o)))
check('c) 1920: the welcome and closing cards are centred, with no spotlight', TARGETS.every((t, n) => t !== null || steps[n].box === null))
check('c) 1920: no step mentions More', steps.every((s) => !s.text.includes(IN_MORE)))

// a) 1512 and 1280: everything has a real, visible spotlight
for (const width of [1512, 1280]) {
  await setWidth(width)
  steps = await walk()
  const bad = TARGETS.map((t, n) => ({ t, n, s: steps[n] })).filter(({ t, s }) => t !== null && !(s.box && s.box.width > 0 && s.box.height > 0 && inside(s.box, s)))
  check(`a) ${width}: every step with an item spotlights something of non-zero size inside the window`, bad.length === 0, bad.map(({ t, s }) => [t, s.box]))
  check(`a) ${width}: every card fits the window`, steps.every((s) => inside(s.card, s)), steps.map((s) => s.card))
}

// b) 1210 and 1024: items in More point at More, the rest at themselves
for (const width of [1210, 1024]) {
  await setWidth(width)
  steps = await walk()
  const holds = steps[0].holds
  console.log(`MEASURE ${width}: More holds ${holds.join(', ') || 'nothing'}`)
  check(`b) ${width}: More holds something to point at`, holds.length > 0, holds)
  const viaMore = TARGETS.map((t, n) => ({ t, s: steps[n] })).filter(({ t }) => t && holds.includes(t))
  const direct = TARGETS.map((t, n) => ({ t, s: steps[n] })).filter(({ t }) => t && !holds.includes(t))
  check(`b) ${width}: each step whose item is in More spotlights More and says so`, viaMore.every(({ s }) => near(s.box, s.more) && s.text.includes(IN_MORE)), viaMore.map(({ t, s }) => [t, s.box, s.more, s.text.includes(IN_MORE)]))
  check(`b) ${width}: every other step spotlights its own item and says nothing about More`, direct.every(({ s }) => near(s.box, s.own) && !s.text.includes(IN_MORE)), direct.filter(({ s }) => !(near(s.box, s.own) && !s.text.includes(IN_MORE))).map(({ t, s }) => [t, s.box, s.own]))
  check(`b) ${width}: every card fits the window`, steps.every((s) => inside(s.card, s)), steps.map((s) => s.card))
}

// d) resizing during the Kinds step
await setWidth(1920)
await page.locator('button[title="Help and tour"]').click(); await page.waitForTimeout(1200)
const kindsStep = TARGETS.indexOf('kinds')
for (let n = 0; n < kindsStep; n++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(150) }
let s = await tour('kinds')
check('d) at 1920 the Kinds step spotlights Kinds', near(s.box, s.own) && !s.text.includes(IN_MORE), s)
await setWidth(1024); await page.waitForTimeout(200)
s = await tour('kinds')
check('d) narrowed to 1024, it moves to More and says so', near(s.box, s.more) && s.text.includes(IN_MORE), s)
await setWidth(1920); await page.waitForTimeout(200)
s = await tour('kinds')
check('d) widened again, it is back on Kinds', near(s.box, s.own) && !s.text.includes(IN_MORE), s)
await page.keyboard.press('Escape')

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS')
process.exit(fails.length ? 1 : 0)
