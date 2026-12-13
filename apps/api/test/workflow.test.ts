import assert from 'node:assert/strict'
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

describe('the 90-second story', () => {
  test('Ben asks Asha, Asha accepts, previews, hands back, Ben confirms', async () => {
    assert.deepEqual(await roomsOf(h, t.asha), [12, 14])

    const created = await call(h, t.ben, 'POST', '/covers', { body: { covererId: 'asha', rooms: [16, 14] } })
    assert.equal(created.status, 201)
    assert.equal(created.json.cover.status, 'requested')
    assert.deepEqual(created.json.cover.rooms, [14, 16])
    const id = created.json.cover.id

    const incoming = (await dashboard(h, t.asha)).incoming
    assert.deepEqual(incoming.map((c: { id: string }) => c.id), [id])
    // A request alone grants nothing.
    assert.deepEqual(await roomsOf(h, t.asha), [12, 14])

    assert.equal((await call(h, t.asha, 'POST', `/covers/${id}/accept`)).status, 200)
    const during = await dashboard(h, t.asha)
    assert.deepEqual(during.rooms.map((r: { room: number }) => r.room), [12, 14, 16])
    const room14 = during.rooms.find((r: { room: number }) => r.room === 14)
    assert.deepEqual(room14.reasons.map((r: { kind: string }) => r.kind), ['regular', 'cover'])
    assert.equal(room14.reasons[1].requester.name, 'Ben')

    const preview = await getPreview(h, t.asha, id)
    assert.deepEqual(preview.keep.map(k => k.room), [12, 14])
    assert.deepEqual(preview.giveBack, [16])
    // Previewing changes nothing.
    assert.deepEqual(await roomsOf(h, t.asha), [12, 14, 16])

    await requestReturn(h, t.asha, id)
    // Cover stays active until Ben confirms.
    assert.deepEqual(await roomsOf(h, t.asha), [12, 14, 16])
    assert.equal((await dashboard(h, t.ben)).myCover.status, 'return_pending')

    const confirmed = await call(h, t.ben, 'POST', `/covers/${id}/confirm-return`, {
      body: { previewVersion: preview.version },
    })
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.json))
    assert.equal(confirmed.json.cover.status, 'ended')
    assert.deepEqual(confirmed.json.covererRooms, [12, 14])
    assert.deepEqual(await roomsOf(h, t.asha), [12, 14])
    // Ben's regular assignments were never touched.
    assert.deepEqual((await dashboard(h, t.ben)).regularRooms, [14, 16])

    const audit = await call(h, t.dana, 'GET', '/lead/audit')
    assert.deepEqual(
      audit.json.entries.map((e: { event: string }) => e.event),
      ['cover.return_confirmed', 'cover.return_requested', 'cover.accepted', 'cover.requested'],
    )
    const last = audit.json.entries[0]
    assert.equal(last.actor.id, 'ben')
    assert.equal(last.coverId, id)
    assert.deepEqual(last.details.giveBack, [16])
  })

  test('room check explains room 16 during and after cover, and room 14 throughout', async () => {
    const check = async (room: number) => (await call(h, t.asha, 'GET', `/rooms/${room}/check`)).json
    assert.equal((await check(16)).receives, false)
    assert.equal((await check(14)).receives, true)
    const id = await startCover(h, t.ben, asha(), [14, 16])
    const during = await check(16)
    assert.equal(during.receives, true)
    assert.deepEqual(during.reasons, [{ kind: 'cover', coverId: id, requester: { id: 'ben', name: 'Ben' } }])
    assert.equal((await check(14)).reasons.length, 2)
    const version = await requestReturn(h, t.asha, id)
    await call(h, t.ben, 'POST', `/covers/${id}/confirm-return`, { body: { previewVersion: version } })
    assert.equal((await check(16)).receives, false)
    assert.deepEqual((await check(14)).reasons, [{ kind: 'regular' }])
    assert.equal((await call(h, t.asha, 'GET', '/rooms/99/check')).status, 404)
  })

  test('a declined request grants no coverage', async () => {
    const created = await call(h, t.ben, 'POST', '/covers', { body: { covererId: 'asha', rooms: [14, 16] } })
    const id = created.json.cover.id
    const declined = await call(h, t.asha, 'POST', `/covers/${id}/decline`)
    assert.equal(declined.json.cover.status, 'declined')
    assert.deepEqual(await roomsOf(h, t.asha), [12, 14])
    assert.equal((await call(h, t.asha, 'POST', `/covers/${id}/accept`)).status, 409)
    assert.deepEqual(await roomsOf(h, t.asha), [12, 14])
    assert.equal((await dashboard(h, t.ben)).myCover.status, 'declined')
    // Ben may ask again after a decline.
    assert.equal((await call(h, t.ben, 'POST', '/covers', { body: { covererId: 'cara', rooms: [14] } })).status, 201)
  })
})

describe('permissions and transitions', () => {
  test('only the returning colleague can confirm', async () => {
    const id = await startCover(h, t.ben, asha(), [14, 16])
    const version = await requestReturn(h, t.asha, id)
    for (const token of [t.asha, t.cara, t.dana]) {
      const res = await call(h, token, 'POST', `/covers/${id}/confirm-return`, { body: { previewVersion: version } })
      assert.equal(res.status, 403)
    }
    assert.equal((await dashboard(h, t.ben)).myCover.status, 'return_pending')
    assert.deepEqual(await roomsOf(h, t.asha), [12, 14, 16])
  })

  test('only the asked colleague can answer, and only the coverer can request the return', async () => {
    const created = await call(h, t.ben, 'POST', '/covers', { body: { covererId: 'asha', rooms: [14, 16] } })
    const id = created.json.cover.id
    assert.equal((await call(h, t.cara, 'POST', `/covers/${id}/accept`)).status, 403)
    assert.equal((await call(h, t.ben, 'POST', `/covers/${id}/accept`)).status, 403)
    await call(h, t.asha, 'POST', `/covers/${id}/accept`)
    const preview = await getPreview(h, t.asha, id)
    const res = await call(h, t.ben, 'POST', `/covers/${id}/request-return`, { body: { previewVersion: preview.version } })
    assert.equal(res.status, 403)
    assert.equal((await call(h, t.cara, 'GET', `/covers/${id}/handover-preview`)).status, 403)
  })

  test('invalid transitions are rejected without changes', async () => {
    const created = await call(h, t.ben, 'POST', '/covers', { body: { covererId: 'asha', rooms: [14, 16] } })
    const id = created.json.cover.id
    const preview = await call(h, t.asha, 'GET', `/covers/${id}/handover-preview`)
    assert.equal(preview.status, 409)
    await call(h, t.asha, 'POST', `/covers/${id}/accept`)
    const version = (await getPreview(h, t.asha, id)).version
    const early = await call(h, t.ben, 'POST', `/covers/${id}/confirm-return`, { body: { previewVersion: version } })
    assert.equal(early.status, 409)
    assert.equal(early.json.error.code, 'INVALID_TRANSITION')
    const again = await call(h, t.asha, 'POST', `/covers/${id}/accept`)
    assert.equal(again.status, 409)
    assert.equal(again.json.error.code, 'ALREADY_DONE')
    const second = await call(h, t.ben, 'POST', '/covers', { body: { covererId: 'cara', rooms: [14] } })
    assert.equal(second.status, 409)
    const events = await rows(h, 'select event from audit_events')
    assert.equal(events.length, 2)
  })

  test('malformed input is rejected and nothing is written', async () => {
    const bad = [
      { covererId: 'asha', rooms: [] },
      { covererId: 'asha', rooms: [14.5] },
      { covererId: 'asha', rooms: [14, 14] },
      { covererId: 'asha', rooms: '14' },
      { covererId: 'asha' },
      { covererId: 'asha', rooms: [12] }, // not one of Ben's rooms
      { covererId: 'ben', rooms: [14] }, // himself
      { covererId: 'dana', rooms: [14] }, // a lead, not a carer
    ]
    for (const body of bad) {
      const res = await call(h, t.ben, 'POST', '/covers', { body })
      assert.ok(res.status === 400 || res.status === 404, `${JSON.stringify(body)} -> ${res.status}`)
    }
    assert.equal((await call(h, t.ben, 'POST', '/covers', { body: { covererId: 'asha', rooms: [14] }, key: null })).status, 400)
    assert.equal((await call(h, t.ben, 'POST', '/covers', { body: { covererId: 'asha', rooms: [14] }, key: 'short' })).status, 400)
    assert.equal((await call(h, t.ben, 'GET', '/covers/not-a-uuid')).status, 400)
    assert.equal((await call(h, t.ben, 'GET', '/covers/6f1c1d0e-0000-4000-8000-000000000000')).status, 404)
    assert.equal((await call(h, t.asha, 'POST', '/covers/6f1c1d0e-0000-4000-8000-000000000000/request-return', { body: { previewVersion: 'zz' } })).status, 400)
    assert.equal((await call(h, t.dana, 'PUT', '/lead/staff/asha/regular-rooms', { body: { rooms: [99] } })).status, 400)
    const count = await rows<{ n: string }>(h, 'select count(*)::text as n from cover_periods')
    assert.equal(count[0]?.n, '0')
    assert.equal((await rows(h, 'select 1 from audit_events')).length, 0)
  })

  test('a carer who is covering cannot go on a break, and someone on a break cannot cover', async () => {
    await startCover(h, t.ben, asha(), [14, 16])
    const busy = await call(h, t.asha, 'POST', '/covers', { body: { covererId: 'cara', rooms: [12] } })
    assert.equal(busy.status, 409)
    const away = await call(h, t.cara, 'POST', '/covers', { body: { covererId: 'ben', rooms: [18] } })
    assert.equal(away.status, 409)
  })

  test('a request cannot be accepted once the requester has started covering someone else', async () => {
    // Ben asks Asha. While that request waits, Ben agrees to cover Cara.
    const created = await call(h, t.ben, 'POST', '/covers', { body: { covererId: 'asha', rooms: [14, 16] } })
    const fromBen = created.json.cover.id
    const fromCara = await startCover(h, t.cara, { id: 'ben', token: t.ben }, [16, 18])
    // If Asha could accept now, Ben would be on a break while Cara's rooms 16 and 18 depend on him.
    const accept = await call(h, t.asha, 'POST', `/covers/${fromBen}/accept`)
    assert.equal(accept.status, 409)
    assert.equal(accept.json.error.code, 'INVALID_TRANSITION')
    assert.deepEqual(await roomsOf(h, t.asha), [12, 14])
    assert.equal((await dashboard(h, t.ben)).myCover.status, 'requested')
    const cara = await rows<{ status: string }>(h, 'select status from cover_periods where id = $1', [fromCara])
    assert.equal(cara[0]?.status, 'active')
    // Declining is still allowed, so the request does not get stuck.
    assert.equal((await call(h, t.asha, 'POST', `/covers/${fromBen}/decline`)).status, 200)
  })
})

describe('assignments and overlap', () => {
  test('a new regular room survives the handover', async () => {
    const id = await startCover(h, t.ben, asha(), [14, 16])
    const edit = await call(h, t.dana, 'PUT', '/lead/staff/asha/regular-rooms', { body: { rooms: [12, 14, 16] } })
    assert.equal(edit.status, 200)
    const version = await requestReturn(h, t.asha, id)
    const res = await call(h, t.ben, 'POST', `/covers/${id}/confirm-return`, { body: { previewVersion: version } })
    assert.equal(res.status, 200)
    assert.deepEqual(await roomsOf(h, t.asha), [12, 14, 16])
    const room16 = (await dashboard(h, t.asha)).rooms.find((r: { room: number }) => r.room === 16)
    assert.deepEqual(room16.reasons, [{ kind: 'regular' }])
  })

  test('a room reassigned away during cover is not restored', async () => {
    const id = await startCover(h, t.ben, asha(), [14, 16])
    await call(h, t.dana, 'PUT', '/lead/staff/asha/regular-rooms', { body: { rooms: [14] } })
    // Covering keeps 14 and 16 whatever the lead does with regular rooms.
    assert.deepEqual(await roomsOf(h, t.asha), [14, 16])
    const version = await requestReturn(h, t.asha, id)
    await call(h, t.ben, 'POST', `/covers/${id}/confirm-return`, { body: { previewVersion: version } })
    assert.deepEqual(await roomsOf(h, t.asha), [14])
  })

  test('another active cover still keeps a shared room', async () => {
    const fromBen = await startCover(h, t.ben, asha(), [14, 16])
    const fromCara = await startCover(h, t.cara, asha(), [16, 18])
    assert.deepEqual(await roomsOf(h, t.asha), [12, 14, 16, 18])
    const preview = await getPreview(h, t.asha, fromBen)
    assert.deepEqual(preview.giveBack, [])
    assert.deepEqual(preview.keep.map(k => k.room), [12, 14, 16, 18])
    const version = await requestReturn(h, t.asha, fromBen)
    await call(h, t.ben, 'POST', `/covers/${fromBen}/confirm-return`, { body: { previewVersion: version } })
    assert.deepEqual(await roomsOf(h, t.asha), [12, 14, 16, 18])
    const room16 = (await dashboard(h, t.asha)).rooms.find((r: { room: number }) => r.room === 16)
    assert.deepEqual(room16.reasons, [{ kind: 'cover', coverId: fromCara, requester: { id: 'cara', name: 'Cara' } }])
    // Cara's cover is untouched by Ben's confirmation.
    const cara = await rows<{ status: string }>(h, 'select status from cover_periods where id = $1', [fromCara])
    assert.equal(cara[0]?.status, 'active')
  })

  test('lead overview shows computed rooms and open covers', async () => {
    await startCover(h, t.ben, asha(), [14, 16])
    const res = await call(h, t.dana, 'GET', '/lead/overview')
    assert.equal(res.status, 200)
    const ashaView = res.json.carers.find((c: { staff: { id: string } }) => c.staff.id === 'asha')
    assert.deepEqual(ashaView.regularRooms, [12, 14])
    assert.deepEqual(ashaView.rooms.map((r: { room: number }) => r.room), [12, 14, 16])
    assert.equal(res.json.openCovers.length, 1)
  })
})
