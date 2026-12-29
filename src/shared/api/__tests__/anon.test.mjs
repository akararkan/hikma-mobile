/* The anonymous request: public prefix, no credential, X-Guest-Id only when valid. Run by `npm run test:guest`. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { GUEST_ID_RE, PUBLIC_PREFIX, anonHeaders, publicPath } from '../anon.ts'

const ID = 'AbCdEfGhIjKlMnOpQrStUv'

test('public prefix: relative paths get it, full /api paths and absolute URLs are left alone', () => {
  assert.equal(PUBLIC_PREFIX, '/api/v1/public')
  assert.equal(publicPath('/reels'), '/api/v1/public/reels')
  assert.equal(publicPath('/users/aryan/posts'), '/api/v1/public/users/aryan/posts')
  assert.equal(publicPath('/api/v1/public/reels'), '/api/v1/public/reels')
  assert.equal(publicPath('/api/v1/posts/1'), '/api/v1/posts/1')
  assert.equal(publicPath('https://cdn.example/x.vtt'), 'https://cdn.example/x.vtt')
})

test('an anonymous call carries NO Authorization header, in any spelling, and no cookie', () => {
  const out = anonHeaders({ Accept: 'application/json', Authorization: 'Bearer abc', authorization: 'Bearer abc', AUTHORIZATION: 'x', Cookie: 'sid=1', cookie: 'sid=2' }, ID)
  assert.deepEqual(Object.keys(out).sort(), ['Accept', 'X-Guest-Id'])
  assert.equal(out['X-Guest-Id'], ID)
})

test('X-Guest-Id is sent only when it is exactly 22 base64url characters', () => {
  assert.ok(GUEST_ID_RE.test(ID))
  for (const bad of [undefined, null, '', 'short', ID + 'x', ID.slice(1), 'AbCdEfGhIjKlMnOpQrSt U', 'AbCdEfGhIjKlMnOpQrStU/', 'AbCdEfGhIjKlMnOpQrStU+', 7, {}, ['x']]) {
    assert.equal(Object.hasOwn(anonHeaders({}, bad), 'X-Guest-Id'), false, String(bad))
  }
})

test('a caller-supplied X-Guest-Id cannot override the device id', () => {
  assert.equal(anonHeaders({ 'x-guest-id': 'evil' }, ID)['X-Guest-Id'], ID)
  assert.equal(Object.hasOwn(anonHeaders({ 'X-Guest-Id': 'evil' }, null), 'X-Guest-Id'), false)
})
