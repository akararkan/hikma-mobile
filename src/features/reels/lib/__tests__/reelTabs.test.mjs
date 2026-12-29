// The Reels tab model: Latest and Following only. Run: node --test src/features/reels/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import { FEED_TAB_OPTIONS, DEFAULT_FEED_TAB, normalizeFeedTab, normalizeReelSource } from '../reelTabs.ts'

test('the header offers exactly two tabs, Latest first, and no For You or Friends', () => {
  assert.deepEqual(FEED_TAB_OPTIONS.map(o => o.value), ['latest', 'following'])
  assert.deepEqual(FEED_TAB_OPTIONS.map(o => o.label), ['Latest', 'Following'])
  const values = FEED_TAB_OPTIONS.map(o => o.value)
  assert.ok(!values.includes('for-you') && !values.includes('friends'))
})

test('the default tab is Latest', () => {
  assert.equal(DEFAULT_FEED_TAB, 'latest')
})

test('a stored or typed tab normalizes to one of the two', () => {
  assert.equal(normalizeFeedTab('following'), 'following')
  assert.equal(normalizeFeedTab('latest'), 'latest')
  for (const v of ['for-you', 'friends', '', null, undefined, 42, 'FOLLOWING', {}]) assert.equal(normalizeFeedTab(v), 'latest', String(v))
})

test('a ?src= deep link: the retired sources and unknown values open Latest; the rest are kept', () => {
  for (const v of ['for-you', 'friends', undefined, null, '', 'nonsense']) assert.equal(normalizeReelSource(v), 'latest', String(v))
  for (const v of ['latest', 'following', 'author', 'sound', 'watched', 'none']) assert.equal(normalizeReelSource(v), v)
})
