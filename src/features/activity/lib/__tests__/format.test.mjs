/* Section labels, row times and counts (brief §6.3, §7.3, §22.1 "Section label mapping"). Run: npm run test:activity */
import test from 'node:test'
import assert from 'node:assert/strict'
import { countLabel, rowTime, sectionTitle, clockTime, localeWeekStart } from '../format.ts'
import { at, atCount, activityLang, ACTIVITY_STRINGS } from '../strings.ts'

const BAGHDAD = 'Asia/Baghdad'
const NOW = Date.parse('2026-12-24T07:40:00Z') // Thursday 10:40 in Baghdad

test('every fixed section key maps to a string', () => {
  for (const k of ['today', 'yesterday', 'thisWeek', 'thisMonth', 'unknown']) {
    const s = sectionTitle(k, 'en', NOW, BAGHDAD)
    assert.ok(s && !s.startsWith('activity.'), `${k} → ${s}`)
  }
})

test('month sections show the year only when it is not this year', () => {
  assert.equal(sectionTitle('month:2026-11', 'en', NOW, BAGHDAD), 'November')
  assert.equal(sectionTitle('month:2025-12', 'en', NOW, BAGHDAD), 'December 2025')
})

test('a language with no lines yet falls back to English, never to a key', () => {
  assert.equal(sectionTitle('today', 'ar', NOW, BAGHDAD), 'Today')
  assert.equal(at('ckb', 'activity.title'), 'Your activity')
  assert.equal(activityLang('ku'), 'ckb')
  assert.equal(activityLang('ar-IQ'), 'ar')
})

test('row time depends on the section and the 12/24 h setting', () => {
  const t = Date.parse('2026-12-24T06:41:00Z') // 09:41 Baghdad
  assert.equal(rowTime(t, 'today', BAGHDAD, false), '09:41')
  assert.equal(rowTime(t, 'today', BAGHDAD, true), '9:41 AM')
  assert.equal(rowTime(Date.parse('2026-12-22T18:00:00Z'), 'thisWeek', BAGHDAD, false), 'Tue 21:00')
  assert.equal(rowTime(Date.parse('2026-11-12T09:00:00Z'), 'month:2026-11', BAGHDAD, false), '12 Nov')
  assert.equal(rowTime(Number.NaN, 'today', BAGHDAD), '')
  assert.equal(clockTime(Date.parse('2026-12-24T21:05:00Z'), BAGHDAD, true), '12:05 AM')
})

test('counts: grouped to 99,999, compact above, "+" at the server cap', () => {
  assert.equal(countLabel(0), '0')
  assert.equal(countLabel(2910), '2,910')
  assert.equal(countLabel(99_999), '99,999')
  assert.equal(countLabel(120_400), '120K')
  assert.equal(countLabel(1_250_000), '1.2M')
  assert.equal(countLabel(10_000, 10_000), '10K+')
  assert.equal(countLabel(null), '')
})

test('plural lines use the CLDR form and keep the count placeholder', () => {
  assert.equal(atCount('en', 'activity.removed', 1), '1 removed')
  assert.equal(atCount('en', 'activity.items', 3), '3 items')
  assert.equal(atCount('en', 'activity.items', 1), '1 item')
  assert.equal(atCount('en', 'activity.watchedTimes', 1), 'Watched once')
  assert.equal(atCount('ar', 'activity.items', 11), '11 items') // English forms until Arabic is written
  assert.equal(atCount('en', 'activity.items', 12000, { count: '12K' }), '12K items')
})

test('no line is empty and placeholders are well formed', () => {
  for (const [k, row] of Object.entries(ACTIVITY_STRINGS)) {
    assert.ok(row.en.trim(), k)
    assert.doesNotMatch(row.en.replace(/\{\{\w+\}\}/g, ''), /[{}]/, `malformed placeholder in ${k}`)
  }
})

test('week start never throws and stays in 0..6', () => {
  for (const loc of ['en', 'ar-IQ', 'ckb', 'xx-INVALID']) {
    const w = localeWeekStart(loc)
    assert.ok(w >= 0 && w <= 6, `${loc} → ${w}`)
  }
})
