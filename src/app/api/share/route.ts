import { NextRequest, NextResponse } from 'next/server'
import { get, put } from '@vercel/blob'
import { requireAuth } from '@/lib/require-auth'
import { MAX_ENCODED_LENGTH } from '@/lib/share'

/** Only this shape is ever read back, so a crafted id can't reach another pathname. */
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * Fallback for share links too long for a URL fragment (large content models,
 * dense reference graphs). The same gzip+base64url payload the fragment would
 * carry is stored instead, and the link carries only its blob id.
 *
 * The blob is private, not public: a public blob would be fetchable by
 * anyone who obtained the URL through any means (a log line, a proxy, a
 * shared screenshot) with no login required at all, which is weaker than
 * every other route in this app. Reads go through GET below instead, behind
 * the same session cookie as the rest of the API.
 */
export async function POST(req: NextRequest) {
  const denied = await requireAuth()
  if (denied) return denied

  const body = await req.text()
  if (!body || body.length > MAX_ENCODED_LENGTH) {
    return NextResponse.json({ error: 'Nothing to store, or the payload is too large.' }, { status: 400 })
  }

  // No check for a particular credential up front: @vercel/blob authenticates
  // with BLOB_READ_WRITE_TOKEN when present and otherwise through the
  // deployment's OIDC identity (BLOB_STORE_ID), so the long-lived token can be
  // revoked later without this route noticing. If neither works, put() throws
  // and that is reported as storage being unavailable, not as a user error.
  const id = crypto.randomUUID()
  try {
    await put(`shares/${id}.txt`, body, {
      access: 'private',
      contentType: 'text/plain',
      addRandomSuffix: false,
    })
  } catch (err) {
    console.error('[share] blob write failed', err instanceof Error ? err.message : err)
    return NextResponse.json(
      { error: 'Long-link storage isn’t available on this deployment right now.' },
      { status: 503 }
    )
  }

  return NextResponse.json({ id })
}

export async function GET(req: NextRequest) {
  const denied = await requireAuth()
  if (denied) return denied

  const id = req.nextUrl.searchParams.get('id') ?? ''
  if (!ID_PATTERN.test(id)) {
    return NextResponse.json({ error: 'Not a valid link.' }, { status: 400 })
  }

  // get() resolves null for a missing blob and throws for everything else
  // (bad token, suspended store, network). Only the first is "expired"; the
  // rest are our problem and must not be reported to the user as theirs.
  let result
  try {
    result = await get(`shares/${id}.txt`, { access: 'private' })
  } catch (err) {
    console.error('[share] blob read failed', err instanceof Error ? err.message : err)
    return NextResponse.json(
      { error: 'Shared boards can’t be read right now. Try again shortly.' },
      { status: 502 }
    )
  }
  if (!result) {
    return NextResponse.json({ error: 'This link has expired or no longer exists.' }, { status: 404 })
  }

  return new NextResponse(result.stream, {
    headers: { 'Content-Type': 'text/plain' },
  })
}
