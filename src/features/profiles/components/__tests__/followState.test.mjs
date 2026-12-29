// Follow control state for private accounts (PRIVATE_ACCOUNTS.md §1.1). Run: node --test src/features/profiles/components/
import test from 'node:test'
import assert from 'node:assert/strict'
import { contentLocked, followUiOf, optimisticFollow, wasRequested } from '../followState.ts'

test('followUiOf maps every followState, booleans first', () => {
  assert.equal(followUiOf({ followState: 'SELF' }), 'self')
  assert.equal(followUiOf({ followState: 'MUTUAL' }), 'following')
  assert.equal(followUiOf({ followState: 'FOLLOWING' }), 'following')
  assert.equal(followUiOf({ followState: 'REQUESTED' }), 'requested')
  assert.equal(followUiOf({ followState: 'FOLLOWS_YOU' }), 'follow_back')
  assert.equal(followUiOf({ followState: 'NONE' }), 'follow')
  assert.equal(followUiOf(null), 'follow')
  // An optimistic flip beats the stale state string.
  assert.equal(followUiOf({ isFollowing: true, followState: 'NONE' }), 'following')
  assert.equal(followUiOf({ isRequested: true, followState: 'FOLLOWS_YOU' }), 'requested')
  assert.equal(followUiOf({ isFollowing: false, isRequested: false, followState: 'requested' }), 'requested')
})

test('a private target gets a request, never an optimistic follow', () => {
  assert.deepEqual(optimisticFollow(true), { isFollowing: false, isRequested: true })
  assert.deepEqual(optimisticFollow(false), { isFollowing: true, isRequested: false })
  assert.deepEqual(optimisticFollow(null), { isFollowing: true, isRequested: false })
})

test('wasRequested reads the action, the flag or the state', () => {
  assert.equal(wasRequested({ action: 'REQUESTED' }), true)
  assert.equal(wasRequested({ action: 'FOLLOWED', updatedStatus: { isRequested: true } }), true)
  assert.equal(wasRequested({ updatedStatus: { followState: 'REQUESTED' } }), true)
  assert.equal(wasRequested({ action: 'FOLLOWED', updatedStatus: { isFollowing: true } }), false)
  assert.equal(wasRequested(null), false)
})

test('contentLocked: canViewContent decides; otherwise private + not following; never for yourself', () => {
  assert.equal(contentLocked({ canViewContent: false }, false), true)
  assert.equal(contentLocked({ canViewContent: true, accountPrivate: true }, false), false)
  assert.equal(contentLocked({ accountPrivate: true, isFollowing: false }, false), true)
  assert.equal(contentLocked({ accountPrivate: true, isFollowing: true }, false), false)
  assert.equal(contentLocked({ accountPrivate: null }, false), false)   // older server: unknown → not locked
  assert.equal(contentLocked({ canViewContent: false }, true), false)
  assert.equal(contentLocked(null, false), false)
})
