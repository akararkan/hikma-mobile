// Inbox v2 model (brief §6; contract §2.1). Run: npm run test:notifications
import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeItem, normalizePage, appendPage, markRead, markSeenLocal, removeIds, notePending, sectionRows, filterParam, serializeCache, parseCache } from '../inboxModel.ts'
import { buildSections } from '../inboxSections.ts'

const WIRE = {
  id: 'n1', type: 'POST_REACTED', typeKey: 'social.like', priority: 'P2', text: 'Aryan, Dilan and 5 others liked your post',
  actors: [{ id: 'u1', username: 'aryan', fullName: 'Aryan K', profileImage: 'a.jpg' }, { id: 'u2', username: 'dilan', fullName: 'Dilan' }],
  actorCount: 7, seen: false, isRead: false, createdAt: '2026-12-22T10:00:00Z', route: '/posts/p1', targetType: 'POST', targetId: 'p1',
}

test('normalize: reads the v2 wire shape (nulls omitted = missing keys)', () => {
  const i = normalizeItem(WIRE)
  assert.equal(i.typeKey, 'social.like'); assert.equal(i.text, 'Aryan, Dilan and 5 others liked your post'); assert.equal(i.actorCount, 7)
  assert.deepEqual(i.actors.map(a => a.name), ['Aryan K', 'Dilan']); assert.equal(i.actors[0].image, 'a.jpg'); assert.equal(i.actors[1].image, null)
  assert.deepEqual([i.unread, i.wasUnread, i.seen], [true, true, false]); assert.equal(i.thumbnailUrl, null); assert.equal(i.actionable, null)
  assert.equal(i.createdAt, Date.parse('2026-12-22T10:00:00Z')); assert.equal(i.route, '/posts/p1')
})

test('normalize: caps actors at 3, falls back to the single legacy actor, text falls back to body then title', () => {
  const many = normalizeItem({ ...WIRE, actors: [1, 2, 3, 4, 5].map(n => ({ id: `u${n}`, username: `n${n}` })) })
  assert.equal(many.actors.length, 3)
  const legacy = normalizeItem({ id: 'n2', actorId: 'u9', actorUsername: 'kawa', actorFullName: 'Kawa', body: 'hello', isRead: true })
  assert.deepEqual(legacy.actors.map(a => a.id), ['u9']); assert.equal(legacy.text, 'hello'); assert.equal(legacy.unread, false)
  assert.equal(normalizeItem({ id: 'n3', title: 'T' }).text, 'T')
  assert.equal(normalizeItem({ id: 'n4', typeKey: undefined }).typeKey, 'other')
})

test('normalize: actorCount never below the number of actors or 1; unread derives from readAt when isRead is absent', () => {
  assert.equal(normalizeItem({ id: 'a', actors: [{ id: '1' }, { id: '2' }], aggregateCount: 1 }).actorCount, 2)
  assert.equal(normalizeItem({ id: 'a' }).actorCount, 1)
  assert.equal(normalizeItem({ id: 'a', readAt: '2026-01-01T00:00:00Z' }).unread, false)
  assert.equal(normalizeItem({ id: 'a' }).unread, true)
})

test('normalize: actionable only for the two known kinds with a target; junk and rows without an id are dropped', () => {
  assert.deepEqual(normalizeItem({ ...WIRE, actionable: { kind: 'FOLLOW_BACK', targetUserId: 'u1' } }).actionable, { kind: 'FOLLOW_BACK', targetUserId: 'u1' })
  assert.equal(normalizeItem({ ...WIRE, actionable: { kind: 'DANCE', targetUserId: 'u1' } }).actionable, null)
  assert.equal(normalizeItem({ ...WIRE, actionable: { kind: 'ACCEPT_DECLINE' } }).actionable, null)
  assert.equal(normalizeItem({ text: 'x' }), null); assert.equal(normalizeItem(null), null)
})

test('page: items, nextCursor absent on the last page, counts default to 0', () => {
  const p = normalizePage({ items: [WIRE, { nope: 1 }], nextCursor: 'abc', unseen: 3, unread: 7 })
  assert.equal(p.items.length, 1); assert.equal(p.nextCursor, 'abc'); assert.deepEqual([p.unseen, p.unread], [3, 7])
  const last = normalizePage({ items: [] })
  assert.deepEqual([last.nextCursor, last.unseen, last.unread, last.items.length], [null, 0, 0, 0])
  assert.equal(normalizePage(null).items.length, 0)
})

test('append: a duplicate at a page seam keeps its first position', () => {
  const a = normalizeItem({ id: 'a' }), b = normalizeItem({ id: 'b' }), c = normalizeItem({ id: 'c' })
  assert.deepEqual(appendPage([a, b], [b, c]).map(i => i.id), ['a', 'b', 'c'])
})

test('read / seen / remove are local, immutable and idempotent', () => {
  const items = [normalizeItem({ id: 'a' }), normalizeItem({ id: 'b' })]
  const r = markRead(items, new Set(['a']))
  assert.deepEqual(r.map(i => i.unread), [false, true]); assert.equal(items[0].unread, true)
  assert.deepEqual(markRead(r, 'all').map(i => i.unread), [false, false])
  assert.equal(markRead(r, new Set(['a']))[0], r[0])                       // already read: same object, no churn
  assert.deepEqual(markSeenLocal(items, new Set(['b'])).map(i => i.seen), [false, true])
  assert.deepEqual(removeIds(items, new Set(['a'])).map(i => i.id), ['b'])
})

test('new-notifications pill counts unknown ids once and never touches the list', () => {
  const known = new Set(['a'])
  let p = new Set()
  p = notePending(p, 'a', known); assert.equal(p.size, 0)                  // already in the list
  p = notePending(p, 'n1', known); p = notePending(p, 'n1', known); p = notePending(p, 'n2', known)
  assert.equal(p.size, 2)
  assert.equal(notePending(p, null, known).size, 2); assert.equal(notePending(p, undefined, known).size, 2)
})

test('a row keeps its section after it is read (the list never reshuffles under the finger)', () => {
  const NOW = new Date(2026, 11, 22, 15).getTime()
  const base = { createdAt: new Date(2026, 11, 22, 9).getTime() }
  const items = [{ ...normalizeItem({ id: 'a', isRead: false }), ...base }, { ...normalizeItem({ id: 'b', isRead: true }), ...base }]
  assert.deepEqual(buildSections(sectionRows(items), NOW).map(s => s.key), ['new', 'today'])
  const after = markRead(items, new Set(['a']))
  assert.deepEqual(buildSections(sectionRows(after), NOW).map(s => [s.key, s.rows[0].id]), [['new', 'a'], ['today', 'b']])
})

test('filter parameter is the upper-case enum the server expects', () => {
  assert.equal(filterParam('all'), 'ALL'); assert.equal(filterParam('interactions'), 'INTERACTIONS'); assert.equal(filterParam('uploads'), 'UPLOADS')
})

test('offline cache round-trips and tolerates garbage', () => {
  const page = normalizePage({ items: [WIRE], nextCursor: 'c1', unseen: 1, unread: 2 })
  const back = parseCache(serializeCache(page, 123))
  assert.equal(back.at, 123); assert.equal(back.nextCursor, 'c1'); assert.deepEqual([back.unseen, back.unread], [1, 2])
  assert.deepEqual(back.items[0].actors.map(a => a.name), ['Aryan K', 'Dilan']); assert.equal(back.items[0].text, page.items[0].text)
  assert.equal(back.items[0].createdAt, page.items[0].createdAt); assert.equal(back.items[0].unread, true)
  assert.equal(parseCache('not json'), null); assert.equal(parseCache(null), null); assert.equal(parseCache('{"items":5}'), null)
})
