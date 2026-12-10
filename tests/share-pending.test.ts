/**
 * A share link opened while logged out loses its fragment and query on the
 * redirect after login. The login page parks the share in sessionStorage and
 * the app reads it back once; these pin the locator and that round trip.
 */
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { locateShare, readShareFromUrl, stashShareFromUrl } from '../src/lib/share'

test('locateShare finds an inline fragment', () => {
  assert.deepEqual(locateShare('', '#p=abc'), { inline: 'abc' })
})

test('locateShare finds a blob id in the query', () => {
  assert.deepEqual(locateShare('?s=blob-1', ''), { blobId: 'blob-1' })
})

test('locateShare prefers the fragment and ignores unrelated locations', () => {
  assert.deepEqual(locateShare('?s=blob-1', '#p=abc'), { inline: 'abc' })
  assert.equal(locateShare('?other=1', '#tour'), null)
  assert.equal(locateShare('', ''), null)
})

// A minimal browser: a location the tests rewrite, and a sessionStorage map.
const store = new Map<string, string>()
const loc = { origin: 'http://localhost', search: '', hash: '' }
beforeEach(() => {
  store.clear()
  loc.search = ''
  loc.hash = ''
  ;(globalThis as unknown as { window: unknown }).window = { location: loc }
  ;(globalThis as unknown as { sessionStorage: unknown }).sessionStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v) },
    removeItem: (k: string) => { store.delete(k) },
  }
})

test('a share in the URL is read directly and nothing is parked', async () => {
  loc.hash = '#p=inline-1'
  assert.equal(await readShareFromUrl(), 'inline-1')
  assert.equal(store.size, 0)
})

test('the login page parks a share and the app reads it back once', async () => {
  loc.hash = '#p=inline-2'
  stashShareFromUrl()
  assert.equal(store.size, 1)

  // After the redirect the URL is bare
  loc.hash = ''
  assert.equal(await readShareFromUrl(), 'inline-2')
  assert.equal(await readShareFromUrl(), null, 'offered once, then gone')
})

test('a URL with no share parks nothing', () => {
  loc.hash = '#tour'
  loc.search = '?error=1'
  stashShareFromUrl()
  assert.equal(store.size, 0)
})

test('a parked blob link keeps its id', async () => {
  loc.search = '?s=blob-2'
  stashShareFromUrl()
  loc.search = ''
  // The blob path fetches; capture the request instead of making it
  const calls: string[] = []
  ;(globalThis as unknown as { fetch: unknown }).fetch = async (url: string) => {
    calls.push(url)
    return { ok: true, text: async () => 'from-blob' }
  }
  assert.equal(await readShareFromUrl(), 'from-blob')
  assert.deepEqual(calls, ['/api/share?id=blob-2'])
})
