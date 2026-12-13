import assert from 'node:assert/strict'
import { test } from 'node:test'
import { en, te, type MessageKey } from '../src/i18n/catalog.ts'
import { placeholders, roomPhrase, translate } from '../src/i18n/translate.ts'

test('every Telugu string uses the same placeholders as English', () => {
  for (const [key, value] of Object.entries(te)) {
    assert.ok(key in en, `Telugu key ${key} does not exist in English`)
    assert.deepEqual(placeholders(value), placeholders(en[key as MessageKey]), key)
  }
})

test('the handover flow is fully translated', () => {
  const handoverKeys = (Object.keys(en) as MessageKey[]).filter(key => /^(preview|break|covering|incoming|rooms|reason)\./.test(key))
  const missing = handoverKeys.filter(key => !(key in te))
  assert.deepEqual(missing, [])
})

test('missing Telugu strings fall back to English', () => {
  assert.equal(translate('te', 'app.name'), 'ShiftCover')
  assert.equal(translate('te', 'preview.keep'), 'ఉంచుకోండి')
  assert.equal(translate('en', 'reason.cover', { name: 'Ben' }), 'Covering for Ben')
})

test('room lists read naturally for one room and for several', () => {
  assert.equal(roomPhrase('en', [16]), 'room 16')
  assert.equal(roomPhrase('en', [14, 16]), 'rooms 14 and 16')
  assert.equal(roomPhrase('en', [12, 14, 16]), 'rooms 12, 14 and 16')
  assert.equal(
    translate('en', 'break.confirmed', { name: 'Asha', rooms: roomPhrase('en', [16]) }),
    'You are back. Asha gave back room 16.',
  )
  assert.equal(roomPhrase('te', [16]), 'గది 16')
  assert.equal(roomPhrase('te', [14, 16]), 'గదులు 14 మరియు 16')
})

test('Telugu sentences never glue a case ending onto a Latin name or a time', () => {
  // Endings such as కి, ని, గా or ను fused to {name} or {time} read badly with names written in English letters.
  for (const [key, value] of Object.entries(te)) {
    assert.doesNotMatch(value, /\{(name|time|rooms|other)\}[ఀ-౿]/, key)
  }
})
