import test from 'node:test'
import assert from 'node:assert/strict'
import { iosStoreState, androidStoreState, lookupUrl, parseLookup, createIosLookup, LOOKUP_TIMEOUT_MS, LOOKUP_CACHE_MS, LOOKUP_FAIL_CACHE_MS } from '../storeState.ts'
import { makeKv, NOW, H } from './helpers.mjs'

const apple = v => JSON.stringify({ resultCount: 1, results: [{ version: v, trackName: 'x' }] })

test('iOS mapping: store >= target confirmed, lower missing, no clean version unknown', () => {
  assert.equal(iosStoreState('2.0.0', '2.0.0'), 'confirmed')
  assert.equal(iosStoreState('2.1', '2.0.0'), 'confirmed')
  assert.equal(iosStoreState('1.9.9', '2.0.0'), 'missing')
  assert.equal(iosStoreState(null, '2.0.0'), 'unknown')
  assert.equal(iosStoreState('2.0.0-beta', '2.0.0'), 'unknown')
  assert.equal(iosStoreState('2.0.0', 'x'), 'unknown')
})

test('Android mapping: Play offers it confirmed, offers none missing, unavailable unknown', () => {
  assert.equal(androidStoreState('available'), 'confirmed')
  assert.equal(androidStoreState('none'), 'missing')
  assert.equal(androidStoreState('unavailable'), 'unknown')
  assert.equal(androidStoreState('anything else'), 'unknown')
})

test('the lookup address carries only the bundle id and a two-letter region', () => {
  assert.equal(lookupUrl('com.ika.mobile', 'IQ'), 'https://itunes.apple.com/lookup?bundleId=com.ika.mobile&country=iq')
  assert.equal(lookupUrl('com.ika.mobile', 'zzz'), 'https://itunes.apple.com/lookup?bundleId=com.ika.mobile&country=us')
  assert.equal(lookupUrl('com.ika.mobile', null), 'https://itunes.apple.com/lookup?bundleId=com.ika.mobile&country=us')
  for (const bad of ['', 'nodots', 'com.ika.mobile&x=1', 'com.ika mobile', '../../x', 'a.b/c', 'x'.repeat(200) + '.com']) assert.equal(lookupUrl(bad, 'us'), null, bad)
})

test('Apple answers are hostile input too', () => {
  assert.equal(parseLookup(apple('2.0.0')), '2.0.0')
  for (const bad of ['', '{', 'null', '{}', '{"results":[]}', '{"results":[{}]}', '{"results":[{"version":"2.0.0-beta"}]}', '{"results":[{"version":7}]}', 7, null]) assert.equal(parseLookup(bad), null)
})

function lookup(get, over = {}) {
  let t = NOW
  const kv = makeKv()
  const calls = []
  const l = createIosLookup({ kv, now: () => t, bundleId: 'com.ika.mobile', region: 'us', get: async (url, ms) => { calls.push({ url, ms }); return get(url, ms) }, ...over })
  return { l, calls, advance: ms => { t += ms }, kv }
}

test('the store lookup: 3 second timeout asked, cached 6 hours, mapped to the three states', async () => {
  const s = lookup(() => apple('2.0.0'))
  assert.equal(await s.l.state('2.0.0'), 'confirmed')
  assert.equal(s.calls[0].ms, LOOKUP_TIMEOUT_MS); assert.equal(LOOKUP_TIMEOUT_MS, 3000)
  assert.equal(await s.l.state('2.1.0'), 'missing')           // same cached store version, other target
  assert.equal(s.calls.length, 1)
  s.advance(LOOKUP_CACHE_MS - 1); await s.l.state('2.0.0'); assert.equal(s.calls.length, 1)
  s.advance(1); await s.l.state('2.0.0'); assert.equal(s.calls.length, 2)
})

test('a failed or timed out lookup is unknown, and is not retried on every call', async () => {
  const s = lookup(() => { throw new Error('timeout') })
  assert.equal(await s.l.state('2.0.0'), 'unknown')
  assert.equal(await s.l.state('2.0.0'), 'unknown')
  assert.equal(s.calls.length, 1)
  s.advance(LOOKUP_FAIL_CACHE_MS); await s.l.state('2.0.0'); assert.equal(s.calls.length, 2)
})

test('a hostile bundle id never reaches the network; a damaged cache is a miss', async () => {
  const s = lookup(() => apple('2.0.0'), { bundleId: 'com.x&y=1' })
  assert.equal(await s.l.state('2.0.0'), 'unknown')
  assert.equal(s.calls.length, 0)
  const d = lookup(() => apple('2.0.0'))
  d.kv.set('nibras.update.iosLookup.v1', '{broken')
  assert.equal(await d.l.state('2.0.0'), 'confirmed')
})
