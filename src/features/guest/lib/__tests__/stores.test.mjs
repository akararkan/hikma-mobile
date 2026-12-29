/* The device stores: intent (TTL, hostile input), nudge counters, watch events, guest id. Run by `npm run test:guest`. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { INTENT_TTL_MS, NUDGE } from '@nibras/guest-core'
import { createIntentStore } from '../intentStore.ts'
import { createNudgeStore, readNudgeState, localDay } from '../nudgeStore.ts'
import { createWatchStore, topicIdsForTags, WATCH_MAX_AGE_MS } from '../watchStore.ts'
import { createGuestIdStore } from '../guestId.ts'

const memory = (seed = {}) => {
  const m = new Map(Object.entries(seed))
  return { get: k => m.get(k) ?? null, set: (k, v) => { m.set(k, v) }, remove: k => { m.delete(k) }, _m: m }
}
const T0 = Date.UTC(2026, 11, 29, 12, 0, 0)
const clockOf = () => { const c = { now: T0 }; c.fn = () => c.now; return c }

/* ---------- intent ---------- */
test('intent: held in memory until Create account / Log in, then written; Not now clears both', () => {
  const kv = memory(); const c = clockOf()
  const s = createIntentStore(kv, c.fn)
  assert.equal(s.hold('like', { kind: 'reel', id: 'r1' }, '/reels/r1'), true)
  assert.equal(kv._m.size, 0, 'nothing is stored while the sheet is open')
  assert.equal(s.read().kind, 'intent')
  s.persist()
  assert.equal(kv._m.size, 1)
  assert.equal(createIntentStore(kv, c.fn).read().intent.action, 'like')       // survives an app restart
  s.clear()
  assert.equal(kv._m.size, 0)
  assert.equal(s.read(), null)
})

test('intent: lasts 30 minutes, not a second more', () => {
  const kv = memory(); const c = clockOf()
  const s = createIntentStore(kv, c.fn)
  s.hold('follow', { kind: 'profile', id: 'u1' }, '/u/aryan'); s.persist()
  const later = createIntentStore(kv, c.fn)
  c.now = T0 + INTENT_TTL_MS
  assert.ok(later.read(), 'at the limit it is still valid')
  c.now = T0 + INTENT_TTL_MS + 1
  assert.equal(later.read(), null)
  assert.equal(kv._m.size, 0, 'an expired record is deleted')
})

test('intent: stored values are hostile input and are refused field by field', () => {
  const good = { v: 1, action: 'like', target: { kind: 'reel', id: 'r1' }, returnTo: '/reels/r1', createdAt: T0 }
  const bad = [
    'not json', '[]', 'null', '7', '{}',
    JSON.stringify({ ...good, action: 'drop_table' }),
    JSON.stringify({ ...good, action: 'buy', target: { kind: 'reel', id: 'r1' } }),
    JSON.stringify({ ...good, target: { kind: 'reel', id: '../etc' } }),
    JSON.stringify({ ...good, returnTo: 'https://evil.test/' }),
    JSON.stringify({ ...good, returnTo: '//evil.test' }),
    JSON.stringify({ ...good, returnTo: 'javascript:alert(1)' }),
    JSON.stringify({ ...good, createdAt: T0 + 3_600_000 }),                      // from the future
    JSON.stringify({ ...good, createdAt: 'yesterday' }),
    JSON.stringify({ ...good, v: 2 }),
    JSON.stringify({ v: 1, route: true, returnTo: 'https://evil.test', createdAt: T0 }),
  ]
  for (const raw of bad) {
    const kv = memory({ 'nibras.guest.intent': raw })
    assert.equal(createIntentStore(kv, () => T0).read(), null, raw)
    assert.equal(kv._m.size, 0, `deleted: ${raw}`)
  }
  const ok = memory({ 'nibras.guest.intent': JSON.stringify({ ...good, evil: '<script>', extra: { a: 1 } }) })
  const r = createIntentStore(ok, () => T0).read()
  assert.deepEqual(Object.keys(r.intent).sort(), ['action', 'createdAt', 'returnTo', 'target', 'v'], 'unknown fields are dropped')
})

test('intent: an action or target that is not valid holds nothing', () => {
  const s = createIntentStore(memory(), () => T0)
  assert.equal(s.hold('launch', null, '/reels'), false)
  assert.equal(s.hold('like', { kind: 'profile', id: 'u1' }, '/reels'), false)
  assert.equal(s.read(), null)
})

test('intent: a return-only record (an account-only screen) is checked the same way', () => {
  const kv = memory(); const s = createIntentStore(kv, () => T0)
  s.holdReturn('/chats'); s.persist()
  assert.deepEqual(createIntentStore(kv, () => T0).read(), { kind: 'return', returnTo: '/chats' })
  s.holdReturn('https://evil.test/'); s.persist()
  assert.deepEqual(createIntentStore(kv, () => T0).read(), { kind: 'return', returnTo: '/reels' }, 'hostile return paths end at /reels')
})

/* ---------- nudge ---------- */
test('nudge: first at 8, then every 10, never within 3 minutes of the last', () => {
  const kv = memory(); const c = clockOf()
  const s = createNudgeStore(kv, c.fn)
  const shown = []
  for (let i = 1; i <= 40; i++) { c.now += 20_000; if (s.countView() === 'soft') { shown.push(i); c.now += 1000 } }
  assert.equal(shown[0], 8)
  assert.equal(shown[1], 18)
  assert.equal(shown[2], 28)
  assert.equal(shown[3], 38)
  // the 3-minute rule: 10 reels in 100 s would be due, but it is too soon
  const k2 = memory(); const c2 = clockOf(); const s2 = createNudgeStore(k2, c2.fn)
  let first = null; const burst = []
  for (let i = 1; i <= 30; i++) { c2.now += 1000; const r = s2.countView(); if (r === 'soft') { first ??= i; burst.push(i) } }
  assert.equal(first, 8)
  assert.equal(burst.length, 1, 'ten reels inside 30 seconds ask only once')
  assert.ok(burst.every((n, i) => i === 0 || (n - burst[i - 1]) * 1000 >= NUDGE.cooldownMs), '3 minutes between two nudges')
})

test('nudge: after 3 dismissals it backs off to every 20; it is never a hard wall', () => {
  const kv = memory(); const c = clockOf(); const s = createNudgeStore(kv, c.fn)
  for (let n = 0; n < 3; n++) { s.dismissed() }
  assert.equal(s.state().dismissals, 3)
  const shown = []
  for (let i = 1; i <= 70; i++) { c.now += 60_000; const r = s.countView(); assert.notEqual(r, 'hard'); if (r === 'soft') shown.push(i) }
  const gaps = shown.slice(1).map((n, i) => n - shown[i])
  assert.ok(gaps.length >= 1 && gaps.every(g => g >= 20), `gaps ${gaps}`)
  assert.equal(NUDGE.hardWallPerDay, null)
})

test('nudge: the counters reset each local day, and they live only on this device (a plain key, no network)', () => {
  const kv = memory(); const c = clockOf(); const s = createNudgeStore(kv, c.fn)
  for (let i = 0; i < 5; i++) { c.now += 5000; s.countView() }
  assert.equal(s.state().viewedToday, 5)
  c.now += 36 * 3600_000
  s.countView()
  assert.equal(s.state().viewedToday, 1)
  assert.equal(s.state().day, localDay(c.now))
  assert.deepEqual([...kv._m.keys()], ['nibras.guest.nudge'])
})

test('nudge: a damaged stored state starts fresh instead of blocking anything', () => {
  for (const raw of ['x', '[]', 'null', '{"viewedToday":-5}', '{"viewedToday":1e999}', '{"day":7,"sinceNudge":"a"}']) {
    const st = readNudgeState(raw)
    assert.ok(st.viewedToday >= 0 && Number.isSafeInteger(st.viewedToday), raw)
    assert.ok(st.sinceNudge >= 0 && st.dismissals >= 0)
  }
})

/* ---------- watch events ---------- */
test('watch: only what was watched a good part of, twice or more, becomes a topic; events expire after 14 days and are deleted on clear', () => {
  const kv = memory(); const c = clockOf(); const s = createWatchStore(kv, c.fn)
  s.record(['football', 'travel'], 18_000, 20_000)
  s.record(['football'], 15_000, 20_000)
  s.record(['cars'], 1_000, 30_000)                    // skipped quickly
  s.record(['travel'], 20_000, 20_000)
  assert.deepEqual(s.topics(), ['travel', 'football'], 'ranked by how much of each reel was watched')
  c.now += WATCH_MAX_AGE_MS + 1000
  assert.deepEqual(s.topics(), [], 'older than 14 days is not used')
  s.record(['music'], 30_000, 30_000); s.record(['music'], 30_000, 30_000)
  assert.deepEqual(s.topics(), ['music'])
  s.clear()
  assert.equal(kv._m.size, 0)
})

test('watch: tags map to the app topics by id or by word, at most 8, no duplicates', () => {
  const catalog = ['music', 'movies_series', 'football', 'travel', 'books_poetry']
  assert.deepEqual(topicIdsForTags(['football', 'movies', 'poetry', 'football', 'zzz'], catalog), ['football', 'movies_series', 'books_poetry'])
  assert.deepEqual(topicIdsForTags(['a', 'b'], catalog), [])
  assert.equal(topicIdsForTags(catalog.concat(catalog), catalog, 2).length, 2)
})

/* ---------- guest id ---------- */
test('guest id: made once from 16 random bytes, 22 characters, stable, forgotten after sign-up', () => {
  const kv = memory(); let n = 0
  const store = createGuestIdStore(kv, () => new Uint8Array(16).fill(++n))
  const a = store.get()
  assert.match(a, /^[A-Za-z0-9_-]{22}$/)
  assert.equal(store.get(), a)
  assert.equal(createGuestIdStore(kv, () => new Uint8Array(16).fill(99)).get(), a, 'the stored one is reused after a restart')
  store.forget()
  assert.equal(kv._m.size, 0)
  assert.notEqual(store.get(), a)
})

test('guest id: a stored value that is not a valid id is replaced; a wrong random source never makes an id', () => {
  const kv = memory({ 'nibras.guest.id': 'x'.repeat(40) })
  const id = createGuestIdStore(kv, () => new Uint8Array(16).fill(7)).get()
  assert.match(id, /^[A-Za-z0-9_-]{22}$/)
  assert.throws(() => createGuestIdStore(memory(), () => new Uint8Array(8)).get())
})
