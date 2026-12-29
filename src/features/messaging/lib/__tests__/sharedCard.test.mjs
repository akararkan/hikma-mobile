// Shared-content card in a chat (brief §21; contract §6). Run: npm run test:chat
import test from 'node:test'
import assert from 'node:assert/strict'
import { cardModel, clampAspect, durationText } from '../sharedCard.ts'

const REEL = { contentType: 'REEL', contentId: 'r1', available: true, author: { id: 'u1', username: 'aryan', fullName: 'Aryan K', profileImage: 'a.jpg' }, caption: 'Watch this', thumbnailUrl: 't.jpg', width: 720, height: 1280, aspectRatio: 0.5625, durationMs: 23000, route: '/reels/r1' }

test('card: a reel keeps its real tall shape, shows play + duration', () => {
  const m = cardModel(REEL)
  assert.equal(m.available, true); assert.equal(m.aspect, 0.5625); assert.equal(m.showPlay, true); assert.equal(m.duration, '0:23')
  assert.equal(m.authorName, 'Aryan K'); assert.equal(m.route, '/reels/r1'); assert.equal(m.thumbnail, 't.jpg')
})

test('card: an unavailable item shows NOTHING about the content (no author, caption, thumbnail, route)', () => {
  const m = cardModel({ ...REEL, available: false, unavailableReason: 'NOT_VISIBLE' })
  assert.deepEqual([m.available, m.authorName, m.caption, m.thumbnail, m.route, m.showPlay], [false, '', null, null, null, false])
})

test('card: in a message request the thumbnail is withheld until accepted', () => {
  assert.equal(cardModel(REEL, { requestPending: true }).thumbnail, null)
  assert.equal(cardModel(REEL, { requestPending: false }).thumbnail, 't.jpg')
})

test('card: aspect is computed from width/height when the ratio is missing, then clamped to 0.56–1.91', () => {
  assert.equal(cardModel({ ...REEL, aspectRatio: null, width: 1000, height: 500 }).aspect, 1.91)   // 2.0 → clamped
  assert.equal(cardModel({ ...REEL, aspectRatio: null, width: 400, height: 1000 }).aspect, 0.56)   // 0.4 → clamped
  assert.equal(cardModel({ ...REEL, aspectRatio: null, width: 800, height: 600 }).aspect, 800 / 600)
  assert.equal(clampAspect(null), 1); assert.equal(clampAspect(0), 1); assert.equal(clampAspect(NaN), 1)
})

test('card: a post carousel shows 1/N; a single image shows none; captions are capped at 140', () => {
  assert.equal(cardModel({ ...REEL, contentType: 'POST', carouselCount: 5 }).carousel, '1/5')
  assert.equal(cardModel({ ...REEL, contentType: 'POST', carouselCount: 1 }).carousel, null)
  assert.equal(cardModel({ ...REEL, contentType: 'POST', carouselCount: null }).carousel, null)
  assert.equal(cardModel({ ...REEL, caption: 'x'.repeat(300) }).caption.length, 140)
})

test('card: play mark and duration are for reels only', () => {
  const p = cardModel({ ...REEL, contentType: 'POST' })
  assert.deepEqual([p.showPlay, p.duration], [false, null])
})

test('card: author falls back to the username; a null share has no card', () => {
  assert.equal(cardModel({ ...REEL, author: { id: 'u', username: 'dilan' } }).authorName, 'dilan')
  assert.equal(cardModel(null), null); assert.equal(cardModel({}), null)
})

test('duration text: m:ss, null for missing/zero', () => {
  assert.equal(durationText(61_000), '1:01'); assert.equal(durationText(0), null); assert.equal(durationText(undefined), null)
})
