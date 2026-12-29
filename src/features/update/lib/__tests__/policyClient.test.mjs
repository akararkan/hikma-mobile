import test from 'node:test'
import assert from 'node:assert/strict'
import { createPolicyClient, policyUrl, POLICY_TIMEOUT_MS, FAILURE_BACKOFF_MS, POLICY_MAX_BYTES } from '../policyClient.ts'
import { createPolicyStore, policyKey } from '../policyStore.ts'
import { makeKv, rawPolicy, NOW, H } from './helpers.mjs'

function setup(resp) {
  let t = NOW
  const kv = makeKv()
  const store = createPolicyStore(kv)
  const calls = []
  const transport = { async get(platform, o) { calls.push({ platform, ...o }); return typeof resp === 'function' ? resp(o, calls.length) : resp } }
  const client = createPolicyClient({ transport, store, now: () => t })
  return { client, store, kv, calls, advance: ms => { t += ms }, now: () => t }
}
const ok = (p = rawPolicy(), etag = '"v1"') => ({ status: 200, etag, text: JSON.stringify(p) })

test('a good answer is parsed, cached with lastCheckedAt, and asked with a 5 second timeout', async () => {
  const s = setup(ok())
  const r = await s.client.check('android', 'launch')
  assert.equal(r.kind, 'updated'); assert.equal(r.policy.latest, '2.0.0')
  assert.equal(s.calls[0].timeoutMs, POLICY_TIMEOUT_MS); assert.equal(POLICY_TIMEOUT_MS, 5000)
  const saved = s.store.get('android')
  assert.equal(saved.policy.latest, '2.0.0'); assert.equal(saved.lastCheckedAt, NOW); assert.equal(saved.etag, '"v1"')
})

test('gaps: launch 1 hour, foreground 6 hours, manual and 426 never wait', async () => {
  const s = setup(ok())
  assert.equal((await s.client.check('android', 'launch')).kind, 'updated')
  s.advance(H - 1); assert.equal((await s.client.check('android', 'launch')).kind, 'skipped')
  s.advance(1); assert.notEqual((await s.client.check('android', 'launch')).kind, 'skipped')
  s.advance(6 * H - 1); assert.equal((await s.client.check('android', 'foreground')).kind, 'skipped')
  s.advance(1); assert.notEqual((await s.client.check('android', 'foreground')).kind, 'skipped')
  assert.notEqual((await s.client.check('android', 'manual')).kind, 'skipped')
  assert.notEqual((await s.client.check('android', 'api_upgrade_required')).kind, 'skipped')
})

test('ETag / 304: the saved ETag is sent back, 304 keeps the policy and refreshes lastCheckedAt', async () => {
  const s = setup((o, n) => (n === 1 ? ok() : { status: 304, etag: '"v1"', text: '' }))
  await s.client.check('android', 'launch')
  s.advance(2 * H)
  const r = await s.client.check('android', 'launch')
  assert.equal(r.kind, 'not_modified')
  assert.equal(s.calls[1].etag, '"v1"')
  assert.equal(s.store.get('android').policy.latest, '2.0.0')
  assert.equal(s.store.get('android').lastCheckedAt, NOW + 2 * H)
})

test('a failure keeps the last good policy; a short back-off stops retries on every foreground, a manual check ignores it', async () => {
  let fail = false
  const s = setup((o, n) => { if (fail) throw new Error('offline'); return ok() })
  await s.client.check('android', 'launch')
  fail = true
  s.advance(7 * H)
  assert.deepEqual(await s.client.check('android', 'foreground'), { kind: 'failed', why: 'network' })
  assert.equal(s.store.get('android').policy.latest, '2.0.0')            // the last good one stays
  s.advance(FAILURE_BACKOFF_MS - 1)
  assert.equal((await s.client.check('android', 'foreground')).kind, 'skipped')
  assert.equal((await s.client.check('android', 'manual')).kind, 'failed')
  s.advance(FAILURE_BACKOFF_MS)
  assert.equal((await s.client.check('android', 'launch')).kind, 'failed')
})

test('hostile answers are refused and never replace the last good policy', async () => {
  const bad = [
    ['500', { status: 500, etag: null, text: '' }],
    ['not json', { status: 200, etag: null, text: '<html>captive portal</html>' }],
    ['array', { status: 200, etag: null, text: '[]' }],
    ['wrong platform', { status: 200, etag: null, text: JSON.stringify(rawPolicy({ platform: 'ios' })) }],
    ['min above latest', { status: 200, etag: null, text: JSON.stringify(rawPolicy({ minSupported: '3.0.0' })) }],
    ['51 blocked', { status: 200, etag: null, text: JSON.stringify(rawPolicy({ blocked: Array.from({ length: 51 }, (_, i) => `1.0.${i}`) })) }],
    ['too big', { status: 200, etag: null, text: ' '.repeat(POLICY_MAX_BYTES + 1) }],
  ]
  for (const [name, resp] of bad) {
    let n = 0
    const s = setup(() => (++n === 1 ? ok() : resp))
    await s.client.check('android', 'launch')
    s.advance(2 * H)
    const r = await s.client.check('android', 'launch')
    assert.equal(r.kind, 'failed', name)
    assert.equal(s.store.get('android').policy.latest, '2.0.0', name)
  }
})

test('404 (no policy yet) is remembered as asked, and keeps whatever we have', async () => {
  let n = 0
  const s = setup(() => (++n === 1 ? ok() : { status: 404, etag: null, text: '' }))
  await s.client.check('android', 'launch')
  s.advance(2 * H)
  assert.equal((await s.client.check('android', 'launch')).kind, 'none')
  assert.equal(s.store.get('android').policy.latest, '2.0.0')
})

test('a damaged or hostile stored copy is parsed again and dropped; one platform never reads the other', async () => {
  const s = setup(ok())
  await s.client.check('android', 'launch')
  s.kv.set(policyKey('android'), JSON.stringify({ policy: { ...rawPolicy(), latest: 'v2' }, etag: '"x"', lastCheckedAt: NOW }))
  assert.equal(s.store.get('android').policy, null)
  s.kv.set(policyKey('android'), '{broken')
  assert.equal(s.store.get('android').policy, null)
  assert.equal(s.store.get('ios').policy, null)
  s.kv.set(policyKey('ios'), JSON.stringify({ policy: rawPolicy(), etag: null, lastCheckedAt: NOW }))     // an android policy filed under ios
  assert.equal(s.store.get('ios').policy, null)
})

test('policyUrl: our own API; the development override is INERT in a production build', () => {
  const base = 'https://api.example.org'
  assert.equal(policyUrl({ apiBase: base, platform: 'ios', isDev: false }), `${base}/api/v1/app/version-policy?platform=ios`)
  assert.equal(policyUrl({ apiBase: `${base}/`, platform: 'android', isDev: false, override: 'http://localhost:9/fake.json' }), `${base}/api/v1/app/version-policy?platform=android`)
  assert.equal(policyUrl({ apiBase: base, platform: 'android', isDev: true, override: 'http://localhost:9/fake.json' }), 'http://localhost:9/fake.json?platform=android')
  assert.equal(policyUrl({ apiBase: base, platform: 'android', isDev: true, override: 'http://localhost:9/p?platform=android' }), 'http://localhost:9/p?platform=android')
  assert.equal(policyUrl({ apiBase: base, platform: 'android', isDev: true, override: 'file:///etc/passwd' }), `${base}/api/v1/app/version-policy?platform=android`)
  assert.equal(policyUrl({ apiBase: '', platform: 'android', isDev: false }), null)
})

test('the backend\'s 404 {"code":"no_policy"} (no policy set yet) means: no policy, show nothing; a good one that was cached stays', async () => {
  const noPolicy = { status: 404, etag: null, text: JSON.stringify({ code: 'no_policy' }) }
  const s = setup(noPolicy)
  const r = await s.client.check('android', 'launch')
  assert.equal(r.kind, 'none')
  assert.equal(s.store.get('android').policy, null)
  assert.equal(s.store.get('android').lastCheckedAt, NOW)                  // asked: the 1 hour gap applies, no hammering
  assert.equal((await s.client.check('android', 'launch')).kind, 'skipped')
  // with a good policy cached first, a later 404 never erases it
  let n = 0
  const t = setup(() => (++n === 1 ? ok() : noPolicy))
  await t.client.check('android', 'launch'); t.advance(2 * H)
  assert.equal((await t.client.check('android', 'launch')).kind, 'none')
  assert.equal(t.store.get('android').policy.latest, '2.0.0')
})

test('the exact ten keys the backend sends parse, with null for recommended, nextMin and minOs', async () => {
  const body = { platform: 'ios', latest: '2.0.0', recommended: null, minSupported: '1.2.0', blocked: [], nextMin: null, minOs: null, rolloutPercent: 100, requireVersionHeader: false, notes: {} }
  assert.equal(Object.keys(body).length, 10)
  const a = setup(ok(body)); const ra = await a.client.check('ios', 'launch')
  assert.equal(ra.kind, 'updated')
  assert.equal(ra.policy.recommended, null); assert.equal(ra.policy.nextMin, null); assert.equal(ra.policy.minOs, null)
  assert.equal(ra.policy.requireVersionHeader, false); assert.deepEqual(ra.policy.blocked, [])
  const full = { ...body, recommended: '2.0.0', blocked: ['1.3.1'], nextMin: { version: '1.5.0', after: NOW + 1000 }, minOs: '16.0', rolloutPercent: 25, requireVersionHeader: true, notes: { en: ['Faster'], ar: ['أسرع'], ckb: ['خێراتر'], kmr: ['Zûtir'] } }
  const b = setup(ok(full)); const rb = await b.client.check('ios', 'launch')
  assert.equal(rb.kind, 'updated')
  assert.deepEqual(rb.policy.nextMin, { version: '1.5.0', after: NOW + 1000 })
  assert.equal(rb.policy.minOs, '16.0'); assert.equal(rb.policy.rolloutPercent, 25); assert.equal(rb.policy.requireVersionHeader, true)
  assert.deepEqual(rb.policy.notes.ckb, ['خێراتر'])
})
