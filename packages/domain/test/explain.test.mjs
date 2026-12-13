// New checks added on top of the starter suite in coverage.test.mjs (which is kept unchanged).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { roomsAfterHandover } from '../src/coverage.ts'
import { coverageByRoom, explainRoom, handoverPreview } from '../src/explain.ts'

const A = Object.freeze({ id: 'A', requesterId: 'ben', rooms: Object.freeze([14, 16]) })
const B = Object.freeze({ id: 'B', requesterId: 'cara', rooms: Object.freeze([16, 18]) })

test('roomsAfterHandover leaves inputs unchanged and removes duplicates', () => {
  const regular = [14, 12, 14]
  const covers = [{ id: 'A', rooms: [16, 14, 16] }]
  const snapshot = JSON.stringify({ regular, covers })
  assert.deepEqual(roomsAfterHandover(regular, covers, null), [12, 14, 16])
  assert.equal(JSON.stringify({ regular, covers }), snapshot)
})

test('Room 14 is listed once with both reasons while Asha covers Ben', () => {
  const coverage = coverageByRoom([12, 14], [A])
  assert.deepEqual(coverage.map(entry => entry.room), [12, 14, 16])
  assert.deepEqual(coverage[1], {
    room: 14,
    reasons: [{ kind: 'regular' }, { kind: 'cover', coverId: 'A', requesterId: 'ben' }],
  })
})

test('Preview of Ben returning keeps 12 and 14 and gives back only 16', () => {
  const preview = handoverPreview([12, 14], [A], 'A')
  assert.deepEqual(preview.keep, [
    { room: 12, reasons: [{ kind: 'regular' }] },
    { room: 14, reasons: [{ kind: 'regular' }] },
  ])
  assert.deepEqual(preview.giveBack, [16])
})

test('Another active cover keeps a shared room during a preview', () => {
  const preview = handoverPreview([12, 14], [A, B], 'A')
  assert.deepEqual(preview.giveBack, [])
  assert.deepEqual(preview.keep.find(entry => entry.room === 16), {
    room: 16,
    reasons: [{ kind: 'cover', coverId: 'B', requesterId: 'cara' }],
  })
})

test('Preview of an unknown period changes nothing', () => {
  const preview = handoverPreview([12, 14], [A], 'missing')
  assert.deepEqual(preview.keep.map(entry => entry.room), [12, 14, 16])
  assert.deepEqual(preview.giveBack, [])
})

test('explainRoom gives plain reasons and a negative answer for other rooms', () => {
  assert.deepEqual(explainRoom(16, [12, 14], [A]), {
    room: 16,
    receives: true,
    reasons: [{ kind: 'cover', coverId: 'A', requesterId: 'ben' }],
  })
  assert.deepEqual(explainRoom(20, [12, 14], [A]), { room: 20, receives: false, reasons: [] })
})

test('Preview agrees with roomsAfterHandover for all 2,048 generated cases', () => {
  const rooms = [12, 14, 16]
  const subsets = Array.from({ length: 8 }, (_, mask) =>
    rooms.filter((_, index) => (mask & (1 << index)) !== 0),
  )
  let count = 0
  for (const regular of subsets) {
    for (const a of subsets) {
      for (const b of subsets) {
        // 'retry-A' previews ending A again after A has already been removed.
        for (const mode of ['A', 'B', 'unknown', 'retry-A']) {
          const ending = mode === 'retry-A' ? 'A' : mode
          const covers = [
            { id: 'A', requesterId: 'ben', rooms: a },
            { id: 'B', requesterId: 'cara', rooms: b },
          ].filter(cover => !(mode === 'retry-A' && cover.id === 'A'))
          const detail = JSON.stringify({ regular, a, b, mode })
          const preview = handoverPreview(regular, covers, ending)
          const kept = preview.keep.map(entry => entry.room)
          assert.deepEqual(kept, roomsAfterHandover(regular, covers, ending), detail)
          const before = roomsAfterHandover(regular, covers, null)
          // Every room before the handover is either kept or given back, never both.
          assert.deepEqual([...kept, ...preview.giveBack].sort((x, y) => x - y), before, detail)
          // Every kept room names at least one reason that survives the ending period.
          for (const entry of preview.keep) {
            assert.ok(entry.reasons.length > 0, detail)
            assert.ok(entry.reasons.every(reason => reason.kind === 'regular' || reason.coverId !== ending), detail)
          }
          count++
        }
      }
    }
  }
  assert.equal(count, 2048)
})
