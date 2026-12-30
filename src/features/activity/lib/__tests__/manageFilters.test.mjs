/* Sort, type and date filters, and the time-zone boundaries (BRIEF E9). Run: npm run test:activitymanage */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  addDays, activeChips, clearChips, customRange, DEFAULT_FILTERS, dayOf, filtersKey, hasActiveFilters, inRange, normalizeFilters,
  presetRange, rangeToInstants, removeChip, toQuery, validDay, zonedDayStart, TYPE_VALUES,
} from '../manageFilters.ts'

const BAGHDAD = 'Asia/Baghdad'          // UTC+3, no daylight saving
const NY = 'America/New_York'            // UTC-5 / UTC-4
const AUCKLAND = 'Pacific/Auckland'      // UTC+13 in December

test('a local day starts at local midnight, as a UTC instant', () => {
  assert.equal(new Date(zonedDayStart('2026-12-20', BAGHDAD)).toISOString(), '2026-12-19T21:00:00.000Z')
  assert.equal(new Date(zonedDayStart('2026-12-20', NY)).toISOString(), '2026-12-20T05:00:00.000Z')
  assert.equal(new Date(zonedDayStart('2026-12-20', 'UTC')).toISOString(), '2026-12-20T00:00:00.000Z')
  assert.equal(new Date(zonedDayStart('2026-12-20', AUCKLAND)).toISOString(), '2026-12-19T11:00:00.000Z')
})

test('daylight-saving days are 23 and 25 hours long, not 24', () => {
  const day = (d) => (zonedDayStart(addDays(d, 1), NY) - zonedDayStart(d, NY)) / 3_600_000
  assert.equal(day('2026-03-08'), 23)
  assert.equal(day('2026-11-01'), 25)
  assert.equal(day('2026-06-15'), 24)
})

test('presets: Last 7 days = today and the six before; Last 30 = 30 days; This year = 1 January to today', () => {
  const now = Date.parse('2026-12-31T09:00:00Z')
  assert.deepEqual(presetRange('last7', now, BAGHDAD), { preset: 'last7', fromDay: '2026-12-25', toDay: '2026-12-31' })
  assert.deepEqual(presetRange('last30', now, BAGHDAD), { preset: 'last30', fromDay: '2026-12-02', toDay: '2026-12-31' })
  assert.deepEqual(presetRange('thisYear', now, BAGHDAD), { preset: 'thisYear', fromDay: '2026-01-01', toDay: '2026-12-31' })
})

test('E9: the preset follows the PERSON\'s day, not UTC (23:30 UTC on 31 Dec is already 1 Jan in Baghdad)', () => {
  const now = Date.parse('2026-12-31T23:30:00Z')
  assert.equal(dayOf(now, 'UTC'), '2026-12-31')
  assert.equal(dayOf(now, BAGHDAD), '2027-01-01')
  assert.equal(presetRange('thisYear', now, BAGHDAD).fromDay, '2027-01-01')
  assert.equal(presetRange('thisYear', now, 'UTC').fromDay, '2026-01-01')
})

test('E9: "This year" at the border: 00:30 on 1 Jan local is in, 23:30 on 31 Dec local is out', () => {
  const now = Date.parse('2026-06-01T12:00:00Z')
  const range = presetRange('thisYear', now, BAGHDAD)
  const firstMinute = Date.parse('2025-12-31T21:30:00Z')       // 00:30 on 1 Jan 2026 in Baghdad (still 31 Dec in UTC)
  const lastOfLastYear = Date.parse('2025-12-31T20:30:00Z')    // 23:30 on 31 Dec 2025 in Baghdad
  assert.equal(inRange(firstMinute, range, BAGHDAD), true)
  assert.equal(inRange(lastOfLastYear, range, BAGHDAD), false)
  assert.equal(inRange(firstMinute, range, 'UTC'), false)       // the same instant is last year for a UTC reader
})

test('the range end is exclusive: the start of the day after the last day', () => {
  const r = { preset: 'custom', fromDay: '2026-12-20', toDay: '2026-12-20' }
  const { from, to } = rangeToInstants(r, BAGHDAD)
  assert.equal(from, '2026-12-19T21:00:00.000Z')
  assert.equal(to, '2026-12-20T21:00:00.000Z')
  assert.equal(inRange(Date.parse('2026-12-20T20:59:59.999Z'), r, BAGHDAD), true)
  assert.equal(inRange(Date.parse('2026-12-20T21:00:00.000Z'), r, BAGHDAD), false)
})

test('custom range: real days only, the first not after the second', () => {
  assert.deepEqual(customRange('2026-12-01', '2026-12-15'), { preset: 'custom', fromDay: '2026-12-01', toDay: '2026-12-15' })
  assert.equal(customRange('2026-12-15', '2026-12-01'), null)
  assert.equal(customRange('2026-02-30', '2026-03-01'), null)
  assert.equal(customRange('', ''), null)
  assert.equal(customRange(' 2026-12-01 ', '2026-12-01')?.fromDay, '2026-12-01')
  assert.equal(validDay('2026-1-1'), false)
})

test('query: type, sort and instants only; "All" and the newest default send nothing extra', () => {
  assert.deepEqual(toQuery('posts', DEFAULT_FILTERS, BAGHDAD), { type: null, sort: 'desc', from: null, to: null })
  const f = { sort: 'asc', type: 'reel', range: { preset: 'custom', fromDay: '2026-12-20', toDay: '2026-12-20' } }
  assert.deepEqual(toQuery('posts', f, BAGHDAD), { type: 'reel', sort: 'asc', from: '2026-12-19T21:00:00.000Z', to: '2026-12-20T21:00:00.000Z' })
})

test('each tab has its own type list; a type from another tab is dropped', () => {
  assert.deepEqual(TYPE_VALUES.posts, ['post', 'reel', 'story'])
  assert.deepEqual(TYPE_VALUES.comments, ['comment', 'reply'])
  assert.deepEqual(TYPE_VALUES.likes, ['post', 'reel', 'comment'])
  assert.equal(normalizeFilters('comments', { ...DEFAULT_FILTERS, type: 'story' }).type, null)
  assert.equal(normalizeFilters('likes', { ...DEFAULT_FILTERS, type: 'comment' }).type, 'comment')
  assert.equal(normalizeFilters('posts', { ...DEFAULT_FILTERS, range: { preset: 'custom', fromDay: '2026-12-20', toDay: '2026-12-01' } }).range, null)
})

test('chips are removable one by one; clear keeps the sort', () => {
  const f = { sort: 'asc', type: 'reel', range: presetRange('last7', Date.parse('2026-12-31T09:00:00Z'), BAGHDAD) }
  assert.deepEqual(activeChips('posts', f), ['type', 'dates'])
  assert.deepEqual(activeChips('posts', removeChip(f, 'type')), ['dates'])
  assert.deepEqual(activeChips('posts', removeChip(f, 'dates')), ['type'])
  assert.equal(removeChip(f, 'type').sort, 'asc')
  const cleared = clearChips(f)
  assert.equal(hasActiveFilters(cleared), false)
  assert.equal(cleared.sort, 'asc')
  assert.equal(hasActiveFilters({ ...DEFAULT_FILTERS, sort: 'asc' }), false)
})

test('the filters key changes with every filter, so a new view always starts over', () => {
  const a = filtersKey('posts', DEFAULT_FILTERS)
  assert.notEqual(a, filtersKey('posts', { ...DEFAULT_FILTERS, sort: 'asc' }))
  assert.notEqual(a, filtersKey('posts', { ...DEFAULT_FILTERS, type: 'reel' }))
  assert.notEqual(a, filtersKey('comments', DEFAULT_FILTERS))
  assert.equal(a, filtersKey('posts', { ...DEFAULT_FILTERS }))
})

test('addDays crosses month and year ends exactly', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addDays('2027-03-01', -1), '2027-02-28')
  assert.equal(addDays('2028-03-01', -1), '2028-02-29')
})
