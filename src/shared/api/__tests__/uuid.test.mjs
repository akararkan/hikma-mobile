// Run: node --test src/shared/api/__tests__/uuid.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { isUuid, newUuid, pathHasMockId, isStaleMockUser } from '../uuid.js'

test('newUuid makes canonical v4 UUIDs, unique, from any byte source', () => {
  const seen = new Set()
  for (let i = 0; i < 500; i++) { const u = newUuid(); assert.ok(isUuid(u), u); assert.equal(u[14], '4'); seen.add(u) }
  assert.equal(seen.size, 500)
  assert.ok(isUuid(newUuid(n => new Uint8Array(n).fill(255))))
  assert.ok(isUuid(newUuid(n => new Uint8Array(n))))
})

test('isUuid rejects the legacy local draft id, mock ids and junk', () => {
  for (const bad of ['mxx2zph0-3hwb8lzm', 'u-amina', '', null, undefined, 42, '123e4567-e89b-12d3-a456-42661417400', 'g23e4567-e89b-12d3-a456-426614174000'])
    assert.equal(isUuid(bad), false, String(bad))
  assert.equal(isUuid('123e4567-e89b-42d3-a456-426614174000'), true)
})

test('pathHasMockId flags fixture ids in API paths only', () => {
  assert.equal(pathHasMockId('/api/v1/stories/by-author/u-amina'), true)
  assert.equal(pathHasMockId('/api/v1/users/u-amina/following?limit=20'), true)
  assert.equal(pathHasMockId('/api/v1/posts/by-author/123e4567-e89b-42d3-a456-426614174000'), false)
  assert.equal(pathHasMockId('/api/v1/publish-jobs'), false)
  assert.equal(pathHasMockId('/api/v1/notification-settings'), false)
  assert.equal(pathHasMockId('/api/v1/notifications/read-all'), false)
  assert.equal(pathHasMockId('/api/v1/users/selin_demir'), false)
  assert.equal(pathHasMockId('/somewhere/u-amina'), false)
})

test('isStaleMockUser drops fixture users in real mode, keeps real ones and mock-mode users', () => {
  assert.equal(isStaleMockUser({ id: 'u-amina' }, false), true)
  assert.equal(isStaleMockUser({ id: 'u-amina' }, true), false)
  assert.equal(isStaleMockUser({ id: '123e4567-e89b-42d3-a456-426614174000' }, false), false)
  assert.equal(isStaleMockUser(null, false), false)
  assert.equal(isStaleMockUser({ name: 'x' }, false), false)
})
