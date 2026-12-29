// The new-comments pill rule. Run: node --test src/features/posts/lib/__tests__/
import test from 'node:test'
import assert from 'node:assert/strict'
import { freshDecision } from '../freshComments.ts'

const base = { legacy: false, viewerId: 'me', scope: 'all', shownIds: ['c1'] }
const created = (commentId, actorId) => ({ eventType: 'COMMENT_CREATED', commentId, actorId })

test('someone else\'s new comment is counted, not inserted', () => {
  assert.equal(freshDecision(created('c9', 'u2'), base), 'count')
})

test('your own comment is skipped: the send path already put it at the top', () => {
  assert.equal(freshDecision(created('c9', 'me'), base), 'skip')
})

test('only "All comments" counts; Mine and People I follow skip', () => {
  assert.equal(freshDecision(created('c9', 'u2'), { ...base, scope: 'mine' }), 'skip')
  assert.equal(freshDecision(created('c9', 'u2'), { ...base, scope: 'following' }), 'skip')
})

test('a row already shown is not counted twice; a missing id is skipped', () => {
  assert.equal(freshDecision(created('c1', 'u2'), base), 'skip')
  assert.equal(freshDecision(created(null, 'u2'), base), 'skip')
})

test('the old oldest-first list and every other event keep the usual handler', () => {
  assert.equal(freshDecision(created('c9', 'u2'), { ...base, legacy: true }), 'append')
  assert.equal(freshDecision({ eventType: 'COMMENT_LIKED', commentId: 'c1' }, base), 'append')
  assert.equal(freshDecision(null, base), 'append')
})

test('signed out (no viewer id): nothing is mistaken for yours', () => {
  assert.equal(freshDecision(created('c9', ''), { ...base, viewerId: null }), 'count')
})
