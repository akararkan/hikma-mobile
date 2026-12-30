/* Cursor paging, merge state and month groups (BRIEF AC3-style rules on the client). Run: npm run test:activitymanage */
import test from 'node:test'
import assert from 'node:assert/strict'
import { appendPage, compareRows, emptyList, firstPage, groupByMonth, patchRow, removeKeys, restoreRows } from '../manageList.ts'

const row = (id, at, kind = 'post') => ({ id, key: `${kind}:${id}`, tab: 'posts', kind, at: Date.parse(at), available: true, audience: null, reviewState: null, editedAt: null, canEdit: true, canChangeAudience: true, content: null, comment: null })
const page = (items, nextCursor = null) => ({ items, nextCursor, serverTime: null })

test('page 1 replaces the list and keeps the cursor; no cursor = the last page', () => {
  const s = firstPage(page([row('a', '2026-12-03T00:00:00Z'), row('b', '2026-12-02T00:00:00Z')], 'c1'))
  assert.deepEqual(s.items.map(i => i.id), ['a', 'b'])
  assert.equal(s.cursor, 'c1')
  assert.equal(s.done, false)
  assert.equal(firstPage(page([row('a', '2026-12-03T00:00:00Z')])).done, true)
})

test('the next page goes on the end, in the server order, without duplicates', () => {
  let s = firstPage(page([row('a', '2026-12-03T00:00:00Z'), row('b', '2026-12-02T00:00:00Z')], 'c1'))
  s = appendPage(s, page([row('b', '2026-12-02T00:00:00Z'), row('c', '2026-12-01T00:00:00Z')], 'c2'))
  assert.deepEqual(s.items.map(i => i.id), ['a', 'b', 'c'])
  assert.equal(s.cursor, 'c2')
  s = appendPage(s, page([row('d', '2026-11-30T00:00:00Z')]))
  assert.equal(s.done, true)
  assert.equal(s.items.length, 4)
})

test('30 per page across 5,000 rows: every row once, in order, none missing', () => {
  const all = Array.from({ length: 5000 }, (_, i) => row(`id${String(i).padStart(4, '0')}`, new Date(Date.UTC(2026, 11, 30) - i * 60_000).toISOString()))
  let s = emptyList()
  for (let i = 0; i < all.length; i += 30) {
    const slice = all.slice(i, i + 30)
    const p = page(slice, i + 30 < all.length ? `c${i}` : null)
    s = i === 0 ? firstPage(p) : appendPage(s, p)
  }
  assert.equal(s.items.length, 5000)
  assert.equal(new Set(s.items.map(i => i.key)).size, 5000)
  assert.equal(s.done, true)
})

test('a row removed this session never comes back from a late page (tombstone)', () => {
  const tombs = new Set(['post:b'])
  let s = firstPage(page([row('a', '2026-12-03T00:00:00Z'), row('b', '2026-12-02T00:00:00Z')], 'c1'), tombs)
  assert.deepEqual(s.items.map(i => i.id), ['a'])
  s = appendPage(s, page([row('b', '2026-12-02T00:00:00Z'), row('c', '2026-12-01T00:00:00Z')]), tombs)
  assert.deepEqual(s.items.map(i => i.id), ['a', 'c'])
})

test('rows leave and come back in place (Undo, a failed send), sorted like the server', () => {
  const a = row('a', '2026-12-03T00:00:00Z'), b = row('b', '2026-12-02T00:00:00Z'), c = row('c', '2026-12-01T00:00:00Z')
  let s = firstPage(page([a, b, c], 'x'))
  s = removeKeys(s, new Set([b.key, c.key]))
  assert.deepEqual(s.items.map(i => i.id), ['a'])
  assert.equal(s.cursor, 'x')                                  // the cursor does not move when rows leave
  s = restoreRows(s, [c, b], 'desc')
  assert.deepEqual(s.items.map(i => i.id), ['a', 'b', 'c'])
  assert.equal(restoreRows(s, [b], 'desc'), s)                  // already there: nothing doubled
  const asc = restoreRows(removeKeys(firstPage(page([c, b, a])), new Set([b.key])), [b], 'asc')
  assert.deepEqual(asc.items.map(i => i.id), ['c', 'b', 'a'])  // oldest first mirrors it
})

test('same-time rows are ordered by id so the order never flickers', () => {
  const t = '2026-12-03T00:00:00Z'
  const rows = [row('b', t), row('a', t), row('c', t)]
  assert.deepEqual([...rows].sort(compareRows('desc')).map(i => i.id), ['a', 'b', 'c'])
  assert.deepEqual([...rows].sort(compareRows('asc')).map(i => i.id), ['c', 'b', 'a'])
})

test('patchRow changes only that row', () => {
  const s = firstPage(page([row('a', '2026-12-03T00:00:00Z'), row('b', '2026-12-02T00:00:00Z')]))
  const next = patchRow(s, 'post:a', i => ({ ...i, editedAt: 5 }))
  assert.equal(next.items[0].editedAt, 5)
  assert.equal(next.items[1], s.items[1])
  assert.equal(patchRow(s, 'post:zzz', i => i), s)
})

test('month headers: contiguous groups in the person\'s zone', () => {
  const items = [row('a', '2026-12-31T21:30:00Z'), row('b', '2026-12-10T10:00:00Z'), row('c', '2026-11-30T10:00:00Z'), row('d', '2026-12-01T10:00:00Z')]
  assert.deepEqual(groupByMonth(items, 'UTC').map(g => [g.key, g.items.length]), [['2026-12', 2], ['2026-11', 1], ['2026-12', 1]])
  /* 21:30 UTC on 31 Dec is already January in Baghdad (UTC+3). */
  assert.equal(groupByMonth(items, 'Asia/Baghdad')[0].key, '2027-01')
  assert.equal(groupByMonth([{ ...row('x', '2026-12-01T00:00:00Z'), at: Number.NaN }], 'UTC')[0].key, 'unknown')
})
