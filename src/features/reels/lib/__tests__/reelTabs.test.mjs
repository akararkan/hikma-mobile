// The Reels tab model: For you and Following; Latest is only an open source. Run: node --test src/features/reels/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import { FEED_TAB_OPTIONS, DEFAULT_FEED_TAB, normalizeFeedTab, normalizeReelSource, shouldFallBackToLatest } from '../reelTabs.ts'

test('the header offers exactly two tabs, For you first, and no Latest or Friends', () => {
  assert.deepEqual(FEED_TAB_OPTIONS.map(o => o.value), ['for-you', 'following'])
  assert.deepEqual(FEED_TAB_OPTIONS.map(o => o.label), ['For you', 'Following'])
  const values = FEED_TAB_OPTIONS.map(o => o.value)
  assert.ok(!values.includes('latest') && !values.includes('friends'))
})

test('the default tab is For you', () => {
  assert.equal(DEFAULT_FEED_TAB, 'for-you')
})

test('a stored or typed tab normalizes to one of the two; a stored latest means For you', () => {
  assert.equal(normalizeFeedTab('following'), 'following')
  assert.equal(normalizeFeedTab('for-you'), 'for-you')
  for (const v of ['latest', 'friends', '', null, undefined, 42, 'FOLLOWING', {}]) assert.equal(normalizeFeedTab(v), 'for-you', String(v))
})

test('a ?src= deep link: latest stays a valid open source; retired and unknown values open For you', () => {
  for (const v of ['friends', undefined, null, '', 'nonsense']) assert.equal(normalizeReelSource(v), 'for-you', String(v))
  for (const v of ['for-you', 'latest', 'following', 'author', 'sound', 'watched', 'none']) assert.equal(normalizeReelSource(v), v)
})

test('For you falls back to the newest reels on an empty first batch or a server failure, never on later batches or a lost connection', () => {
  assert.equal(shouldFallBackToLatest({ first: true, count: 0 }), true)
  assert.equal(shouldFallBackToLatest({ first: true, count: 3 }), false)
  assert.equal(shouldFallBackToLatest({ first: false, count: 0 }), false)
  assert.equal(shouldFallBackToLatest({ first: true, count: 0, error: { status: 404 } }), true)
  assert.equal(shouldFallBackToLatest({ first: true, count: 0, error: { status: 500 } }), true)
  assert.equal(shouldFallBackToLatest({ first: true, count: 0, error: { status: 0, code: 'NETWORK_ERROR' } }), false)
  assert.equal(shouldFallBackToLatest({ first: true, count: 0, error: { status: 401 } }), false)
  assert.equal(shouldFallBackToLatest({ first: false, count: 0, error: { status: 500 } }), false)
})
