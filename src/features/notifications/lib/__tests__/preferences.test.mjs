// Notification preferences (brief §5, contract §3). Run: npm run test:notifications
import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultPrefs, withCategory, isValidTime, validQuietHours, inQuietHours, pauseState, groupOfCategory } from '../preferences.ts'

test('defaults follow §5.1: Likes push off, Suggestions off/off, Security locked on', () => {
  const d = defaultPrefs('Asia/Baghdad')
  const get = (c) => d.categories.find(x => x.category === c)
  assert.equal(d.categories.length, 10)
  assert.deepEqual([get('LIKES').push, get('LIKES').inbox], [false, true])
  assert.deepEqual([get('SUGGESTIONS').push, get('SUGGESTIONS').inbox], [false, false])
  assert.deepEqual([get('SECURITY').push, get('SECURITY').inbox, get('SECURITY').locked], [true, true, true])
  assert.deepEqual([get('MESSAGES').push, get('MESSAGES').inbox], [true, true])
  assert.equal(d.prefs.previewMode, 'WHEN_UNLOCKED'); assert.equal(d.prefs.appIconBadge, 'MESSAGES'); assert.equal(d.prefs.quietHours.enabled, false)
  assert.equal(d.prefs.quietHours.timeZone, 'Asia/Baghdad')
})

test('withCategory flips push and inbox independently and never mutates', () => {
  const d = defaultPrefs()
  const n = withCategory(d, 'LIKES', { push: true })
  assert.equal(n.categories.find(c => c.category === 'LIKES').push, true)
  assert.equal(n.categories.find(c => c.category === 'LIKES').inbox, true)
  assert.equal(d.categories.find(c => c.category === 'LIKES').push, false)
  const m = withCategory(d, 'MESSAGES', { inbox: false })
  assert.deepEqual([m.categories[0].push, m.categories[0].inbox], [true, false])
})

test('the locked Security category cannot be switched off', () => {
  const n = withCategory(defaultPrefs(), 'SECURITY', { push: false, inbox: false })
  const s = n.categories.find(c => c.category === 'SECURITY')
  assert.deepEqual([s.push, s.inbox], [true, true])
})

test('time format HH:MM, 24 h', () => {
  for (const ok of ['00:00', '07:30', '23:59', '12:05']) assert.equal(isValidTime(ok), true, ok)
  for (const bad of ['24:00', '7:30', '12:60', 'ab:cd', '', '12:5', '12-30']) assert.equal(isValidTime(bad), false, bad)
})

test('quiet hours: valid when both times parse and differ; may span midnight', () => {
  assert.equal(validQuietHours({ start: '22:00', end: '07:00' }), true)
  assert.equal(validQuietHours({ start: '09:00', end: '09:00' }), false)
  assert.equal(validQuietHours({ start: '25:00', end: '07:00' }), false)
})

test('quiet hours window: same-day and over-midnight spans, off when disabled', () => {
  const day = { enabled: true, start: '09:00', end: '17:00' }
  assert.equal(inQuietHours(day, 9 * 60), true); assert.equal(inQuietHours(day, 16 * 60 + 59), true)
  assert.equal(inQuietHours(day, 17 * 60), false); assert.equal(inQuietHours(day, 8 * 60), false)
  const night = { enabled: true, start: '22:00', end: '07:00' }
  assert.equal(inQuietHours(night, 23 * 60), true); assert.equal(inQuietHours(night, 3 * 60), true)
  assert.equal(inQuietHours(night, 7 * 60), false); assert.equal(inQuietHours(night, 12 * 60), false)
  assert.equal(inQuietHours({ ...night, enabled: false }, 23 * 60), false)
  assert.equal(inQuietHours({ enabled: true, start: '09:00', end: '09:00' }, 9 * 60), false)
})

test('pause state: off / until a time / indefinite (the 9999 sentinel); an expired pause is off', () => {
  const now = Date.UTC(2026, 11, 22, 12)
  assert.deepEqual(pauseState(null, now), { kind: 'off' })
  assert.deepEqual(pauseState(undefined, now), { kind: 'off' })
  assert.deepEqual(pauseState('2026-12-22T11:00:00Z', now), { kind: 'off' })
  assert.deepEqual(pauseState('2026-12-22T13:00:00Z', now), { kind: 'until', at: Date.UTC(2026, 11, 22, 13) })
  assert.deepEqual(pauseState('9999-12-31T00:00:00Z', now), { kind: 'indefinite' })
  assert.deepEqual(pauseState('garbage', now), { kind: 'off' })
})

test('category → settings group mapping', () => {
  assert.equal(groupOfCategory('MESSAGES'), 'messages')
  assert.equal(groupOfCategory('NOPE'), null)
})
