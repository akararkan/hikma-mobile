// Server route grammar → client route (notifications contract §0). Run: npm run test:notifications
import test from 'node:test'
import assert from 'node:assert/strict'
import { clientHrefOf } from '../clientHref.js'

const ME = { meId: 'me-1' }
const CASES = [
  ['chat at a message', '/chat/c1?m=9', '/chat/c1?m=9'],
  ['message requests', '/chat/requests', '/chat/requests'],
  ['post', '/posts/p1', '/posts/p1'],
  ['comment on a post', '/posts/p1?comment=k4', '/posts/p1?comment=k4'],
  ['reel with comment', '/reels/r1?comment=k4', '/reels/r1?comment=k4'],
  ['profile', '/users/u1', '/u/u1'],
  ['my followers (aggregated follows)', '/users/me/followers', '/user/me-1/followers'],
  ['follow requests', '/follow-requests', '/settings/privacy/follow-requests'],
  ['story (mine)', '/stories/s9', '/story/me-1?id=s9'],
  ['question', '/questions/q1', '/qna/q1'],
  ['research', '/researches/r1', '/research/r1'],
  ['upload job', '/create/uploads/j1', '/create/uploads?job=j1'],
  ['security', '/settings/security', '/settings/security'],
  ['announcement', '/announcements/a1', '/notifications'],
]
for (const [name, from, to] of CASES) test(`href: ${name}`, () => assert.equal(clientHrefOf(from, ME), to))

test('href: answers and comments have no client route; junk is rejected', () => {
  assert.equal(clientHrefOf('/answers/a1', ME), null)
  assert.equal(clientHrefOf('/comments/c1', ME), null)
  assert.equal(clientHrefOf('javascript:alert(1)', ME), null)
  assert.equal(clientHrefOf(null, ME), null)
  assert.equal(clientHrefOf('//evil.test/x', ME), null)           // protocol-relative is never a route
})

test('href: a story or "my followers" route without a known user yields nothing (never a broken route)', () => {
  assert.equal(clientHrefOf('/users/me/followers', {}), null)
  assert.equal(clientHrefOf('/stories/s9', {}), null)
  assert.equal(clientHrefOf('/stories/s9', { storyOwnerId: 'u2' }), '/story/u2?id=s9')
})
