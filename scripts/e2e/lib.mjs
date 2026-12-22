/**
 * Shared scaffolding for the end-to-end scripts in this directory.
 *
 * These scripts drive a real Chrome against a running production build,
 * locally or in CI (.github/workflows/e2e.yml). They use fixed sleeps
 * (waitForTimeout) around the app's 400ms save debounce and React Flow's
 * layout rather than polling for state.
 *
 * With E2E_ARTIFACTS set to a directory, every open page is screenshotted
 * there when the browser closes.
 */
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'

export const ROOT = new URL('../../', import.meta.url).pathname

const ARTIFACTS = process.env.E2E_ARTIFACTS ? path.resolve(process.env.E2E_ARTIFACTS) : null

/**
 * APP_PASSWORD from the environment, else from .env.local, else empty: a
 * server run with ALLOW_NO_PASSWORD=1 and no code has no gate to log into.
 */
export function readPassword() {
  if (process.env.APP_PASSWORD) return process.env.APP_PASSWORD
  const envFile = path.join(ROOT, '.env.local')
  if (!fs.existsSync(envFile)) return ''
  const envText = fs.readFileSync(envFile, 'utf8')
  return envText.match(/^APP_PASSWORD=(.*)$/m)?.[1].trim().replace(/^["']|["']$/g, '') ?? ''
}

/** Local Google Chrome through playwright-core's channel; no browser download. */
export async function launch() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  if (!ARTIFACTS) return browser
  fs.mkdirSync(ARTIFACTS, { recursive: true })
  const script = path.basename(process.argv[1] ?? 'e2e', '.mjs')
  const close = browser.close.bind(browser)
  browser.close = async () => {
    let n = 0
    for (const context of browser.contexts()) {
      for (const page of context.pages()) {
        await page.screenshot({ path: path.join(ARTIFACTS, `${script}-${++n}.png`), fullPage: true }).catch(() => {})
      }
    }
    return close()
  }
  return browser
}

/**
 * A fresh context and page, logged in and on the board. `width` is the
 * viewport's CSS width, 1920 unless a script asks for another: the main bar
 * fits any width by moving items into More (toolbar-overflow.mjs proves it),
 * and 1920 keeps every item in the bar, where the other scripts expect it.
 * `hasTouch` gives the context a touchscreen (navigator.maxTouchPoints > 0)
 * for scripts that drive the touch path; `userAgent` overrides the browser's,
 * for scripts that check a platform rule.
 */
export async function openApp(browser, base, { acceptDownloads = false, hasTouch = false, userAgent, width = 1920 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 1080 }, acceptDownloads, hasTouch, ...(userAgent ? { userAgent } : {}) })
  const page = await context.newPage()
  await page.goto(`${base}/login`)
  if (page.url().includes('/login')) {
    const password = readPassword()
    if (!password) throw new Error(`${base} asks for an access code; set APP_PASSWORD or run the server with ALLOW_NO_PASSWORD=1 and no code`)
    await page.fill('input[name="password"]', password)
    await page.keyboard.press('Enter')
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 })
  }
  await page.waitForSelector('[data-tour="canvas"]')
  return { context, page }
}

/**
 * Fills localStorage with junk under keys the app never reads, in shrinking
 * chunks down to single bytes so essentially nothing is left. Returns the
 * number of junk keys written. Replacing an existing key with a same-sized
 * value still fits in a full store, so an edit meant to fail must grow a board.
 */
export function fillStorage(page) {
  return page.evaluate(() => {
    let n = 0
    for (const size of [256 * 1024, 16 * 1024, 1024, 64, 8, 1]) {
      const chunk = 'x'.repeat(size)
      try { for (;;) { localStorage.setItem(`e2e-junk-${n}`, chunk); n++ } } catch { /* this size no longer fits */ }
    }
    return n
  })
}

/** Removes the junk written by fillStorage. */
export function freeStorage(page) {
  return page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('e2e-junk-')) localStorage.removeItem(k)
  })
}
