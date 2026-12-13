import { test } from 'node:test'
import assert from 'node:assert/strict'
import { roomsAfterHandover } from '../src/coverage.ts'

const A = Object.freeze({ id: 'A', rooms: Object.freeze([14, 16]) })
const B = Object.freeze({ id: 'B', rooms: Object.freeze([16, 18]) })

// Each row describes a separate snapshot of one carer's room assignments.
// A repeated confirmation for A arrives after A has already ended.
const scenarios = [
  ['Cover still active', [12, 14], [A], null, [12, 14, 16]],
  ['Colleague confirms', [12, 14], [A], 'A', [12, 14]],
  ['Two breaks overlap', [12, 14], [A, B], 'A', [12, 14, 16, 18]],
  ['Room 16 becomes regular', [12, 14, 16], [A], 'A', [12, 14, 16]],
  ['Room 12 reassigned', [14], [A], 'A', [14]],
  ['Confirmation repeated', [12, 14], [B], 'A', [12, 14, 16, 18]],
]

for (const [label, regular, active, confirmed, expected] of scenarios) {
  test(label, () => {
    const actual = roomsAfterHandover(Object.freeze(regular), Object.freeze(active), confirmed)
    assert.deepEqual(actual, expected)
  })
}

test('All 2,048 combinations of three rooms, two cover lists and four confirmation inputs', () => {
  const rooms = [12, 14, 16]
  const subsets = Array.from({ length: 8 }, (_, mask) =>
    rooms.filter((_, index) => (mask & (1 << index)) !== 0)
  )
  let count = 0
  for (const regular of subsets) {
    for (const a of subsets) {
      for (const b of subsets) {
        for (const confirmed of [null, 'A', 'B', 'unknown']) {
          const periods = [{ id: 'A', rooms: a }, { id: 'B', rooms: b }]
          // Independent check per room. Keep a room if any surviving reason remains.
          const expected = rooms.filter(room =>
            regular.includes(room) ||
            (confirmed !== 'A' && a.includes(room)) ||
            (confirmed !== 'B' && b.includes(room))
          )
          const actual = roomsAfterHandover(regular, periods, confirmed)
          const detail = JSON.stringify({ regular, a, b, confirmed })
          assert.deepEqual(actual, expected, detail)
          const remaining = periods.filter(period => period.id !== confirmed)
          assert.deepEqual(roomsAfterHandover(regular, remaining, confirmed), expected, detail)
          count++
        }
      }
    }
  }
  assert.equal(count, 2048)
})
