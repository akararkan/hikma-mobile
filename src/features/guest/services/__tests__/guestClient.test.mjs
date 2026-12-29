/* The public API client: GET only, public paths, one "not available", rebuilt from an allow-list. Run by `npm run test:guest`. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createGuestApi, failureOf } from '../guestClient.ts'

const author = { id: 'u1', username: 'aryan', displayName: 'Aryan', avatarUrl: 'https://cdn.example/a.jpg', verified: true }
const post = { id: 'p1', kind: 'reel', caption: 'hello', likeCount: 3, commentCount: 1, publishedAt: '2026-12-01T10:00:00Z', media: [{ position: 0, kind: 'video', url: 'https://cdn.example/v.mp4' }], tags: [{ tag: 'travel', displayName: 'Travel' }], author }
const spy = answer => {
  const calls = []
  return { calls, transport: { get: async (path, query) => { calls.push({ path, query }); return typeof answer === 'function' ? answer(path, query) : answer } } }
}
const failWith = status => { const e = new Error('x'); if (status !== undefined) e.status = status; throw e }

test('every call is a GET with a path and a query and nothing else: no body can carry the nudge counters', async () => {
  const { calls, transport } = spy({ items: [], next: null })
  const api = createGuestApi(transport)
  await api.reels({ cursor: 'c1', limit: 10, lang: 'en' }); await api.posts(); await api.comments('p1'); await api.popularPeople(); await api.trendingTags()
  await api.searchPeople('ar'); await api.searchTags('tr'); await api.tag('travel'); await api.profilePosts('aryan')
  assert.ok(calls.length >= 9)
  for (const c of calls) {
    assert.match(c.path, /^\/[a-z]/, c.path)
    assert.ok(!c.path.includes('/api/'), 'the transport adds the prefix, not the client')
    assert.equal(Object.keys(c).filter(k => !['path', 'query'].includes(k)).length, 0)
    for (const k of Object.keys(c.query ?? {})) assert.ok(['lang', 'cursor', 'limit', 'q'].includes(k), `${c.path}: ${k}`)
  }
})

test('the client names the public paths of docs/guest/BRIEF.md section 6', async () => {
  const { calls, transport } = spy({ items: [], next: null })
  const api = createGuestApi(transport)
  await api.reels(); await api.posts(); await api.comments('p 1/x'); await api.profilePosts('aryan'); await api.tag('سفر')
  assert.deepEqual(calls.map(c => c.path), ['/reels', '/posts', '/posts/p%201%2Fx/comments', '/users/aryan/posts', '/tags/%D8%B3%D9%81%D8%B1'])
})

test('hidden, removed, private and never-existed answer the SAME single state: not_available', async () => {
  for (const status of [404, 410, 403, 400]) {
    const r = await createGuestApi({ get: async () => failWith(status) }).post('p1')
    assert.deepEqual(r, { ok: false, failure: { kind: 'not_available' } }, String(status))
  }
  assert.deepEqual(failureOf({ status: 404 }), failureOf({ status: 410 }))
})

test('other failures: offline (no status), slow down (429 with the wait), failed (5xx); nothing throws', async () => {
  assert.deepEqual((await createGuestApi({ get: async () => failWith() }).reels()).failure, { kind: 'offline' })
  assert.deepEqual((await createGuestApi({ get: async () => { const e = new Error(); e.status = 429; e.retryAfterSeconds = 12; throw e } }).reels()).failure, { kind: 'rate_limited', retryAfterSec: 12 })
  assert.deepEqual((await createGuestApi({ get: async () => { const e = new Error(); e.status = 429; throw e } }).reels()).failure, { kind: 'rate_limited', retryAfterSec: 10 })
  assert.deepEqual((await createGuestApi({ get: async () => failWith(503) }).reels()).failure, { kind: 'failed', status: 503 })
  assert.equal((await createGuestApi({ get: async () => { throw 'a string' } }).reels()).ok, false)
})

test('answers are rebuilt from the allow-list: unknown fields never reach a screen', async () => {
  const dirty = { ...post, email: 'a@b.c', phone: '+964', ip: '1.2.3.4', isPrivate: false, author: { ...author, email: 'x@y.z', birthDate: '2000-01-01', role: 'ADMIN' } }
  const r = await createGuestApi({ get: async () => dirty }).post('p1')
  assert.equal(r.ok, true)
  assert.deepEqual(Object.keys(r.value).sort(), ['author', 'caption', 'commentCount', 'id', 'kind', 'language', 'likeCount', 'media', 'publishedAt', 'tags'])
  assert.deepEqual(Object.keys(r.value.author).sort(), ['avatarUrl', 'displayName', 'id', 'username', 'verified'])
})

test('a profile has exactly the nine public fields', async () => {
  const raw = { id: 'u1', username: 'aryan', displayName: 'A', avatarUrl: null, bio: 'b', verified: false, followersCount: 4, followingCount: 5, postsCount: 6, email: 'x', phone: 'y', birthDate: 'z', isPrivate: false, lastSeenAt: 'now' }
  const r = await createGuestApi({ get: async () => raw }).profile('aryan')
  assert.deepEqual(Object.keys(r.value).sort(), ['avatarUrl', 'bio', 'displayName', 'followersCount', 'followingCount', 'id', 'postsCount', 'username', 'verified'])
})

test('hostile values are repaired or skipped: bad ids, javascript: and http: addresses, negative counts', async () => {
  const rows = { items: [
    { ...post, id: '../x' },
    { ...post, id: 'ok1', likeCount: -4, commentCount: 1e99, media: [{ position: 0, kind: 'image', url: 'javascript:alert(1)' }, { position: 1, kind: 'image', url: 'http://plain.example/a.jpg' }, { position: 2, kind: 'image', url: 'https://cdn.example/ok.jpg' }], author: { ...author, avatarUrl: 'data:text/html,x' } },
    'garbage', null, 7,
  ], next: 'cur' }
  const r = await createGuestApi({ get: async () => rows }).reels()
  assert.equal(r.ok, true)
  assert.equal(r.value.items.length, 1)
  const p = r.value.items[0]
  assert.equal(p.likeCount, 0); assert.equal(p.commentCount, 0)
  assert.deepEqual(p.media.map(m => m.url), ['https://cdn.example/ok.jpg'])
  assert.equal(p.author.avatarUrl, null)
  assert.equal(r.value.next, 'cur')
})

test('a malformed answer is a failure, never a crash or an empty success', async () => {
  for (const bad of [null, 'x', [], { items: 'no' }, 7]) {
    const r = await createGuestApi({ get: async () => bad }).reels()
    assert.equal(r.ok, false, JSON.stringify(bad))
  }
})

test('search needs two characters; page sizes are clamped', async () => {
  const { calls, transport } = spy({ items: [], next: null })
  const api = createGuestApi(transport)
  for (const q of ['', 'a', ' a ']) assert.deepEqual((await api.searchPeople(q)).value, { items: [], next: null }, JSON.stringify(q))
  assert.equal(calls.length, 0, 'a short search never leaves the phone')
  await api.reels({ limit: 500 }); await api.comments('p', { limit: 0 })
  assert.ok(calls[0].query.limit <= 10)
  assert.ok(calls[1].query.limit >= 1)
})
