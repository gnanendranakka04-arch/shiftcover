import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, beforeEach, describe, test } from 'node:test'
import { call, resetData, rows, startHarness, type Harness } from './helpers.ts'
import { dashboard, getPreview, requestReturn, roomsOf, signInAll, startCover, type Tokens } from './flows.ts'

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

const asha = () => ({ id: 'asha', token: t.asha })

async function confirmedEvents(coverId: string): Promise<number> {
  const result = await rows<{ n: number }>(
    h,
    "select count(*)::int as n from audit_events where cover_id = $1 and event = 'cover.return_confirmed'",
    [coverId],
  )
  return result[0]?.n ?? -1
}

async function statusOf(coverId: string): Promise<string | undefined> {
  return (await rows<{ status: string }>(h, 'select status from cover_periods where id = $1', [coverId]))[0]?.status
}

describe('idempotency and retries', () => {
  test('a retried confirmation with the same key replays the first result', async () => {
    const id = await startCover(h, t.ben, asha(), [14, 16])
    const version = await requestReturn(h, t.asha, id)
    const key = randomUUID()
    const body = { previewVersion: version }
    const first = await call(h, t.ben, 'POST', `/covers/${id}/confirm-return`, { body, key })
    const retry = await call(h, t.ben, 'POST', `/covers/${id}/confirm-return`, { body, key })
    assert.equal(first.status, 200)
    assert.equal(retry.status, 200)
    assert.equal(retry.headers['idempotent-replayed'], 'true')
    assert.deepEqual(retry.json, first.json)
    assert.equal(await confirmedEvents(id), 1)
  })

  test('two concurrent confirmations with the same key produce one success event', async () => {
    const id = await startCover(h, t.ben, asha(), [14, 16])
    const version = await requestReturn(h, t.asha, id)
    const key = randomUUID()
    const body = { previewVersion: version }
    const results = await Promise.all([
      call(h, t.ben, 'POST', `/covers/${id}/confirm-return`, { body, key }),
      call(h, t.ben, 'POST', `/covers/${id}/confirm-return`, { body, key }),
    ])
    assert.deepEqual(results.map(r => r.status), [200, 200])
    assert.equal(results.filter(r => r.headers['idempotent-replayed'] === 'true').length, 1)
    assert.equal(await confirmedEvents(id), 1)
    assert.deepEqual(await roomsOf(h, t.asha), [12, 14])
  })

  test('two concurrent confirmations with different keys: one wins, one is told it is already done', async () => {
    const id = await startCover(h, t.ben, asha(), [14, 16])
    const fromCara = await startCover(h, t.cara, asha(), [16, 18])
    const version = await requestReturn(h, t.asha, id)
    const body = { previewVersion: version }
    const results = await Promise.all([
      call(h, t.ben, 'POST', `/covers/${id}/confirm-return`, { body }),
      call(h, t.ben, 'POST', `/covers/${id}/confirm-return`, { body }),
    ])
    const statuses = results.map(r => r.status).sort()
    assert.deepEqual(statuses, [200, 409])
    assert.equal(results.find(r => r.status === 409)?.json.error.code, 'ALREADY_DONE')
    assert.equal(await confirmedEvents(id), 1)
    // The other period was not ended by the duplicate.
    assert.equal(await statusOf(fromCara), 'active')
    assert.deepEqual(await roomsOf(h, t.asha), [12, 14, 16, 18])
  })

  test('reusing a key for a different request is refused', async () => {
    const key = randomUUID()
    const first = await call(h, t.ben, 'POST', '/covers', { body: { covererId: 'asha', rooms: [14] }, key })
    assert.equal(first.status, 201)
    const other = await call(h, t.ben, 'POST', '/covers', { body: { covererId: 'cara', rooms: [16] }, key })
    assert.equal(other.status, 422)
    assert.equal(other.json.error.code, 'IDEMPOTENCY_KEY_REUSED')
  })

  test('concurrent cover requests from one carer create only one period', async () => {
    const results = await Promise.all([
      call(h, t.ben, 'POST', '/covers', { body: { covererId: 'asha', rooms: [14, 16] } }),
      call(h, t.ben, 'POST', '/covers', { body: { covererId: 'cara', rooms: [16] } }),
    ])
    assert.deepEqual(results.map(r => r.status).sort(), [201, 409])
    const count = await rows<{ n: number }>(h, "select count(*)::int as n from cover_periods where requester_id = 'ben'")
    assert.equal(count[0]?.n, 1)
  })
})

describe('stale previews and competing writes', () => {
  test('a lead change after the preview blocks the confirmation until the new preview is confirmed', async () => {
    const id = await startCover(h, t.ben, asha(), [14, 16])
    const oldVersion = await requestReturn(h, t.asha, id)
    const edit = await call(h, t.dana, 'PUT', '/lead/staff/asha/regular-rooms', { body: { rooms: [12, 14, 16] } })
    assert.equal(edit.status, 200)

    const stale = await call(h, t.ben, 'POST', `/covers/${id}/confirm-return`, { body: { previewVersion: oldVersion } })
    assert.equal(stale.status, 409)
    assert.equal(stale.json.error.code, 'STALE_PREVIEW')
    assert.deepEqual(stale.json.error.preview.keep.map((k: { room: number }) => k.room), [12, 14, 16])
    assert.deepEqual(stale.json.error.preview.giveBack, [])
    // Cover is still active and nothing was recorded.
    assert.equal(await statusOf(id), 'return_pending')
    assert.equal(await confirmedEvents(id), 0)

    const fresh = await call(h, t.ben, 'POST', `/covers/${id}/confirm-return`, {
      body: { previewVersion: stale.json.error.preview.version },
    })
    assert.equal(fresh.status, 200)
    assert.deepEqual(await roomsOf(h, t.asha), [12, 14, 16])
  })

  test('a stale preview is also refused when asking for the return', async () => {
    const id = await startCover(h, t.ben, asha(), [14, 16])
    const preview = await getPreview(h, t.asha, id)
    await call(h, t.dana, 'PUT', '/lead/staff/asha/regular-rooms', { body: { rooms: [12] } })
    const res = await call(h, t.asha, 'POST', `/covers/${id}/request-return`, { body: { previewVersion: preview.version } })
    assert.equal(res.status, 409)
    assert.equal(res.json.error.code, 'STALE_PREVIEW')
    assert.equal(await statusOf(id), 'active')
  })

  test('a lead edit racing a confirmation is serialised: either order leaves a consistent result', async () => {
    for (let round = 0; round < 5; round++) {
      await resetData(h)
      t = await signInAll(h)
      const id = await startCover(h, t.ben, asha(), [14, 16])
      const version = await requestReturn(h, t.asha, id)
      const [edit, confirm] = await Promise.all([
        call(h, t.dana, 'PUT', '/lead/staff/asha/regular-rooms', { body: { rooms: [12, 14, 16] } }),
        call(h, t.ben, 'POST', `/covers/${id}/confirm-return`, { body: { previewVersion: version } }),
      ])
      assert.equal(edit.status, 200)
      assert.ok(confirm.status === 200 || confirm.json.error.code === 'STALE_PREVIEW', JSON.stringify(confirm.json))
      // Room 16 survives in both orders: as cover until confirmed, as a regular room afterwards.
      assert.deepEqual(await roomsOf(h, t.asha), [12, 14, 16])
      assert.equal(await confirmedEvents(id), confirm.status === 200 ? 1 : 0)
      assert.equal(await statusOf(id), confirm.status === 200 ? 'ended' : 'return_pending')
    }
  })

  test('a forced failure while saving the audit entry rolls back the whole transition', async () => {
    const id = await startCover(h, t.ben, asha(), [14, 16])
    const version = await requestReturn(h, t.asha, id)
    await h.pool.query(`
      create or replace function test_fail_confirm() returns trigger language plpgsql as $$
      begin
        if new.event = 'cover.return_confirmed' then raise exception 'forced failure for test'; end if;
        return new;
      end $$;
      create trigger test_fail_confirm before insert on audit_events for each row execute function test_fail_confirm();
    `)
    const key = randomUUID()
    try {
      const failed = await call(h, t.ben, 'POST', `/covers/${id}/confirm-return`, { body: { previewVersion: version }, key })
      assert.equal(failed.status, 500)
      assert.equal(failed.json.error.code, 'INTERNAL')
      assert.equal(await statusOf(id), 'return_pending')
      assert.equal(await confirmedEvents(id), 0)
      assert.equal((await rows(h, 'select 1 from idempotency_keys where key = $1', [key])).length, 0)
      assert.deepEqual(await roomsOf(h, t.asha), [12, 14, 16])
    } finally {
      await h.pool.query('drop trigger if exists test_fail_confirm on audit_events; drop function if exists test_fail_confirm();')
    }
    // The same retry now succeeds exactly once.
    const retry = await call(h, t.ben, 'POST', `/covers/${id}/confirm-return`, { body: { previewVersion: version }, key })
    assert.equal(retry.status, 200)
    assert.equal(await confirmedEvents(id), 1)
  })

  test('database constraints reject a second success event for the same transition', async () => {
    const id = await startCover(h, t.ben, asha(), [14, 16])
    await assert.rejects(
      h.pool.query(
        "insert into audit_events (unit_id, actor_id, event, cover_id) values ('north', 'asha', 'cover.accepted', $1)",
        [id],
      ),
      /audit_one_transition_per_cover/,
    )
    await assert.rejects(
      h.pool.query("insert into regular_assignments (unit_id, staff_id, room) values ('north', 'eli', 10)"),
      /foreign key/,
    )
  })
})

describe('restarts', () => {
  test('a pending return survives a server restart', async () => {
    const id = await startCover(h, t.ben, asha(), [14, 16])
    const version = await requestReturn(h, t.asha, id)
    await h.restart()
    // Sessions live in PostgreSQL, so both carers are still signed in.
    assert.equal((await dashboard(h, t.ben)).myCover.status, 'return_pending')
    assert.deepEqual(await roomsOf(h, t.asha), [12, 14, 16])
    const res = await call(h, t.ben, 'POST', `/covers/${id}/confirm-return`, { body: { previewVersion: version } })
    assert.equal(res.status, 200)
    assert.deepEqual(await roomsOf(h, t.asha), [12, 14])
  })
})
