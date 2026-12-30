/* The manage page's wire contract (PHASE0_REPORT §6.1). Run: npm run test:activitymanage */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parseManageItem, parseManagePage, parseSummary, parseBulkResult, idsBody, likeItemsBody, likeRefOf, chunk, isoOf, rowKey, BULK_LIMIT,
} from '../manageWire.ts'

const post = {
  id: 'p1', tab: 'posts', kind: 'reel', at: '2026-12-29T07:12:09.123Z', available: true, audience: 'followers', reviewState: null,
  editedAt: null, canEdit: true, canChangeAudience: true,
  content: { id: 'p1', kind: 'reel', caption: 'hello', thumbUrl: '/m/1.jpg', aspect: 0.5625, durationMs: 15000, mediaCount: 3, expiresAt: null },
}

test('a posts row keeps its fields and resolves the media url through the injected helper', () => {
  const r = parseManageItem(post, 'posts', (u) => `https://cdn${u}`)
  assert.equal(r.key, 'reel:p1')
  assert.equal(r.at, Date.parse('2026-12-29T07:12:09.123Z'))
  assert.equal(r.audience, 'followers')
  assert.equal(r.canEdit, true)
  assert.equal(r.content.thumbUrl, 'https://cdn/m/1.jpg')
  assert.equal(r.content.mediaCount, 3)
  assert.equal(r.content.aspect, 0.5625)
})

test('an unavailable row carries no content at all (privacy), only my own comment text', () => {
  const r = parseManageItem({ id: 'c9', tab: 'comments', kind: 'reply', at: '2026-12-01T00:00:00Z', available: false, comment: { id: 'c9', text: 'mine' }, content: { id: 'x', caption: 'LEAK' } }, 'comments')
  assert.equal(r.available, false)
  assert.equal(r.content, null)
  assert.equal(r.comment.text, 'mine')
  assert.equal(r.canEdit, false)
})

test('held and removed items can never be edited, whatever the server flags say', () => {
  const held = parseManageItem({ ...post, reviewState: 'under_review' }, 'posts')
  assert.equal(held.reviewState, 'under_review')
  assert.equal(held.canEdit, false)
  assert.equal(held.canChangeAudience, false)
  const gone = parseManageItem({ ...post, reviewState: 'removed' }, 'posts')
  assert.equal(gone.canEdit, false)
  assert.equal(parseManageItem({ ...post, reviewState: 'weird' }, 'posts').reviewState, null)
})

test('a kind the tab does not know falls back to the tab default instead of crashing', () => {
  assert.equal(parseManageItem({ id: 'a', kind: 'zzz' }, 'comments').kind, 'comment')
  assert.equal(parseManageItem({ id: 'a' }, 'likes').kind, 'post')
  assert.equal(parseManageItem(null, 'posts').id, '')
})

test('a liked comment keeps its comment, its post and the post owner; the like time is the row time', () => {
  const r = parseManageItem({
    id: 'k1', tab: 'likes', kind: 'comment', at: '2026-12-20T10:00:00.123Z', available: true,
    comment: { id: 'k1', text: 'nice', postId: 'p7' }, content: { id: 'p7', kind: 'post', caption: 'x', author: { id: 'u1', name: 'Aso', verified: true } },
  }, 'likes')
  assert.equal(r.comment.postId, 'p7')
  assert.equal(r.content.author.name, 'Aso')
  assert.equal(r.content.author.verified, true)
  assert.equal(likeRefOf(r).likedAt, '2026-12-20T10:00:00.123Z')
  assert.equal(likeRefOf(r).kind, 'comment')
})

test('a page drops rows with no id, keeps the cursor and the server time', () => {
  const p = parseManagePage({ items: [post, { tab: 'posts' }, null], nextCursor: 'abc', serverTime: '2026-12-31T09:00:00.000Z' }, 'posts')
  assert.equal(p.items.length, 1)
  assert.equal(p.nextCursor, 'abc')
  assert.equal(p.serverTime, Date.parse('2026-12-31T09:00:00.000Z'))
  assert.equal(parseManagePage({ items: [post] }, 'posts').nextCursor, null)
  assert.deepEqual(parseManagePage(undefined, 'posts').items, [])
})

test('summary counts are whole numbers, never negative, with the cap', () => {
  const s = parseSummary({ counts: { posts: 24, comments: '310', likes: -5 }, countCap: 10000 })
  assert.deepEqual(s.counts, { posts: 24, comments: 310, likes: 0 })
  assert.equal(s.countCap, 10000)
  assert.equal(parseSummary({}).countCap, 10000)
})

test('bulk result: done + skipped, the restorable list, the like times the server removed', () => {
  const r = parseBulkResult({ done: 3, skipped: 1, doneIds: ['a', 'b', 'c'], restorableIds: ['a', 'b'], doneItems: [{ id: 'z', kind: 'comment', likedAt: '2026-12-20T10:00:00.123Z' }] })
  assert.equal(r.done, 3)
  assert.equal(r.skipped, 1)
  assert.deepEqual(r.restorableIds, ['a', 'b'])
  assert.equal(r.doneItems[0].likedAt, '2026-12-20T10:00:00.123Z')
  assert.deepEqual(parseBulkResult(null), { done: 0, skipped: 0, doneIds: [], restorableIds: [], doneItems: [] })
})

test('request bodies: distinct ids, at most 100, nothing but ids (no user id)', () => {
  const ids = Array.from({ length: 150 }, (_, i) => `id${i % 120}`)
  const body = idsBody(ids)
  assert.equal(body.ids.length, BULK_LIMIT)
  assert.equal(new Set(body.ids).size, BULK_LIMIT)
  assert.deepEqual(Object.keys(body), ['ids'])
  const likes = likeItemsBody([{ id: 'a', kind: 'post', likedAt: 'T' }, { id: 'a', kind: 'post' }, { id: 'a', kind: 'comment' }, { id: '', kind: 'post' }])
  assert.equal(likes.items.length, 2)                       // the duplicate post and the empty id are gone; a comment with the same id is another row
  assert.deepEqual(Object.keys(likes), ['items'])
})

test('chunk keeps order and never exceeds 100', () => {
  const parts = chunk(Array.from({ length: 230 }, (_, i) => i))
  assert.deepEqual(parts.map(p => p.length), [100, 100, 30])
  assert.equal(parts[1][0], 100)
})

test('iso keeps milliseconds so an original like time round-trips', () => {
  const t = Date.parse('2026-12-20T10:00:00.123Z')
  assert.equal(isoOf(t), '2026-12-20T10:00:00.123Z')
  assert.equal(isoOf(Number.NaN), undefined)
  assert.equal(rowKey('post', 'x'), 'post:x')
})
