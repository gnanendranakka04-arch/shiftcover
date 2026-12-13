import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import { buildApp } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { call, resetData, rows, signIn, startHarness, type Harness } from './helpers.ts'
import { signInAll, startCover, type Tokens } from './flows.ts'

let h: Harness
let t: Tokens

before(async () => {
  h = await startHarness()
})
after(async () => {
  await h.close()
})
beforeEach(async () => {
  await resetData(h)
  t = await signInAll(h)
})

describe('health and sessions', () => {
  test('health endpoint reports the database', async () => {
    const res = await call(h, null, 'GET', '/health')
    assert.equal(res.status, 200)
    assert.equal(res.json.database, 'ok')
  })

  test('protected routes reject missing, malformed and unknown tokens', async () => {
    assert.equal((await call(h, null, 'GET', '/me/dashboard')).status, 401)
    assert.equal((await call(h, 'not a token', 'GET', '/me')).status, 401)
    assert.equal((await call(h, 'x'.repeat(43), 'GET', '/me')).status, 401)
  })

  test('identity comes from the session, never from the request', async () => {
    const res = await call(h, t.ben, 'GET', '/me', { headers: { 'x-staff-id': 'dana' } })
    assert.equal(res.json.me.id, 'ben')
    assert.equal(res.json.me.role, 'carer')
    // A body naming another requester is rejected rather than trusted.
    const forged = await call(h, t.ben, 'POST', '/covers', { body: { covererId: 'asha', rooms: [14], requesterId: 'cara' } })
    assert.equal(forged.status, 400)
  })

  test('sign-out revokes the session', async () => {
    const res = await call(h, t.ben, 'POST', '/auth/sign-out', { key: null })
    assert.equal(res.status, 204)
    assert.equal((await call(h, t.ben, 'GET', '/me')).status, 401)
  })

  test('expired sessions are rejected', async () => {
    await rows(h, "update sessions set expires_at = now() - interval '1 minute'")
    assert.equal((await call(h, t.asha, 'GET', '/me')).status, 401)
  })

  test('only known demo identities can sign in', async () => {
    const res = await call(h, null, 'POST', '/auth/demo-sign-in', { body: { staffId: 'mallory' }, key: null })
    assert.equal(res.status, 404)
    const list = await call(h, null, 'GET', '/auth/demo-identities')
    assert.deepEqual(
      list.json.identities.map((i: { id: string }) => i.id),
      ['asha', 'ben', 'cara', 'dana', 'eli', 'faye'],
    )
  })

  test('demo sign-in is disabled in production even if the flag is set', async () => {
    const config = loadConfig({ NODE_ENV: 'production', DEMO_SIGN_IN: 'true', DATABASE_URL: 'postgres://x@127.0.0.1/x' })
    assert.equal(config.demoSignIn, false)
    const app = await buildApp({ ...config, logLevel: 'silent' }, h.db)
    const res = await app.inject({ method: 'POST', url: '/auth/demo-sign-in', payload: { staffId: 'ben' } })
    assert.equal(res.statusCode, 404)
    assert.equal(res.json().error.code, 'DEMO_DISABLED')
    await app.close()
  })
})

describe('roles and unit isolation', () => {
  test('carers cannot use lead routes and leads cannot take part in cover', async () => {
    assert.equal((await call(h, t.asha, 'GET', '/lead/audit')).status, 403)
    assert.equal((await call(h, t.asha, 'GET', '/lead/overview')).status, 403)
    assert.equal((await call(h, t.ben, 'PUT', '/lead/staff/asha/regular-rooms', { body: { rooms: [12] } })).status, 403)
    assert.equal((await call(h, t.dana, 'POST', '/covers', { body: { covererId: 'asha', rooms: [14] } })).status, 403)
  })

  test('another unit cannot see, answer or confirm a cover period', async () => {
    const created = await call(h, t.ben, 'POST', '/covers', { body: { covererId: 'asha', rooms: [14, 16] } })
    const id = created.json.cover.id
    for (const [method, url] of [
      ['GET', `/covers/${id}`],
      ['GET', `/covers/${id}/handover-preview`],
      ['POST', `/covers/${id}/accept`],
      ['POST', `/covers/${id}/decline`],
    ] as const) {
      const res = await call(h, t.eli, method, url)
      assert.equal(res.status, 404, `${method} ${url}`)
    }
    assert.equal((await call(h, t.faye, 'GET', `/covers/${id}`)).status, 404)
    const status = await rows<{ status: string }>(h, 'select status from cover_periods where id = $1', [id])
    assert.equal(status[0]?.status, 'requested')
  })

  test('a carer cannot ask a colleague from another unit', async () => {
    const res = await call(h, t.eli, 'POST', '/covers', { body: { covererId: 'asha', rooms: [14] } })
    assert.equal(res.status, 404)
  })

  test('a lead can only edit and audit their own unit', async () => {
    const edit = await call(h, t.faye, 'PUT', '/lead/staff/asha/regular-rooms', { body: { rooms: [12] } })
    assert.equal(edit.status, 404)
    await startCover(h, t.ben, { id: 'asha', token: t.asha }, [14, 16])
    const south = await call(h, t.faye, 'GET', '/lead/audit')
    assert.equal(south.status, 200)
    assert.deepEqual(south.json.entries, [])
    const north = await call(h, t.dana, 'GET', '/lead/audit')
    assert.deepEqual(
      north.json.entries.map((e: { event: string }) => e.event),
      ['cover.accepted', 'cover.requested'],
    )
  })

  test('room numbers are scoped to the unit', async () => {
    assert.equal((await call(h, t.eli, 'GET', '/rooms/20/check')).status, 404)
    const res = await call(h, t.eli, 'GET', '/rooms/14/check')
    assert.equal(res.json.receives, true)
  })

  test('a fresh sign-in after a reset still works', async () => {
    const token = await signIn(h, 'cara')
    assert.equal((await call(h, token, 'GET', '/me')).json.me.name, 'Cara')
  })
})
