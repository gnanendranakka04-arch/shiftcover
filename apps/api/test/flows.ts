import assert from 'node:assert/strict'
import { call, signIn, type Harness } from './helpers.ts'

export type Tokens = Record<'asha' | 'ben' | 'cara' | 'dana' | 'eli' | 'faye', string>

export async function signInAll(h: Harness): Promise<Tokens> {
  const ids = ['asha', 'ben', 'cara', 'dana', 'eli', 'faye'] as const
  const entries = await Promise.all(ids.map(async id => [id, await signIn(h, id)] as const))
  return Object.fromEntries(entries) as Tokens
}

/** Requester asks coverer to cover rooms; coverer accepts. Returns the cover ID. */
export async function startCover(
  h: Harness,
  requester: string,
  coverer: { id: string; token: string },
  rooms: number[],
): Promise<string> {
  const created = await call(h, requester, 'POST', '/covers', { body: { covererId: coverer.id, rooms } })
  assert.equal(created.status, 201, JSON.stringify(created.json))
  const id = created.json.cover.id as string
  const accepted = await call(h, coverer.token, 'POST', `/covers/${id}/accept`)
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json))
  assert.equal(accepted.json.cover.status, 'active')
  return id
}

export async function getPreview(h: Harness, token: string, coverId: string) {
  const res = await call(h, token, 'GET', `/covers/${coverId}/handover-preview`)
  assert.equal(res.status, 200, JSON.stringify(res.json))
  return res.json.preview as { version: string; keep: { room: number; reasons: { kind: string }[] }[]; giveBack: number[] }
}

/** Coverer checks the preview, then asks to hand back. Returns the version used. */
export async function requestReturn(h: Harness, covererToken: string, coverId: string): Promise<string> {
  const preview = await getPreview(h, covererToken, coverId)
  const res = await call(h, covererToken, 'POST', `/covers/${coverId}/request-return`, {
    body: { previewVersion: preview.version },
  })
  assert.equal(res.status, 200, JSON.stringify(res.json))
  assert.equal(res.json.cover.status, 'return_pending')
  return preview.version
}

export async function roomsOf(h: Harness, token: string): Promise<number[]> {
  const res = await call(h, token, 'GET', '/me/dashboard')
  assert.equal(res.status, 200, JSON.stringify(res.json))
  return res.json.rooms.map((entry: { room: number }) => entry.room)
}

export async function dashboard(h: Harness, token: string) {
  const res = await call(h, token, 'GET', '/me/dashboard')
  assert.equal(res.status, 200, JSON.stringify(res.json))
  return res.json
}
