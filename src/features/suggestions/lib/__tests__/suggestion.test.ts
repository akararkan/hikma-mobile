// Suggested accounts: the words on a card and the response shape. Run with node --test.
import test from 'node:test'
import assert from 'node:assert/strict'
import { appendUnique, focusFirst, reasonLine, suggestedFrom, whyText, REASON_KEYS } from '../suggestion.ts'

const item = (o: Record<string, unknown> = {}) => ({ id: 'u1', username: 'hana', displayName: 'Hana', reason: { key: 'mutual', count: 3 }, ...o })

test('one reason line per card, with singular and plural', () => {
  assert.equal(reasonLine({ key: 'mutual', count: 1 }), '1 mutual follower')
  assert.equal(reasonLine({ key: 'mutual', count: 12 }), '12 mutual followers')
  assert.equal(reasonLine({ key: 'mutual', count: 1200 }), '1,200 mutual followers')
  assert.equal(reasonLine({ key: 'follows_you' }), 'Follows you')
  assert.equal(reasonLine({ key: 'popular' }), 'Popular on Nibras')
  assert.equal(reasonLine(null), 'Suggested for you')
})

test('no reason ever says who viewed whom', () => {
  for (const key of REASON_KEYS) {
    for (const s of [reasonLine({ key, count: 2 }), whyText({ key, count: 2 })]) {
      assert.doesNotMatch(s, /view(ed)? your|visited|looked at|profile visit/i, `${key}: ${s}`)
    }
  }
})

test('the "why" text explains each reason in plain words', () => {
  assert.equal(whyText({ key: 'mutual', count: 1 }), 'Someone you follow follows this account.')
  assert.equal(whyText({ key: 'mutual', count: 4 }), '4 people you follow follow this account.')
  assert.match(whyText({ key: 'popular' }), /not an ad/)
  assert.match(whyText({ key: 'engaged' }), /only about what you did/)
})

test('the response shape is read defensively', () => {
  const s = suggestedFrom(item({ verified: true, followStatus: 'REQUESTED', famous: false }))!
  assert.equal(s.id, 'u1'); assert.equal(s.verified, true); assert.equal(s.followStatus, 'requested')
  assert.deepEqual(s.reason, { key: 'mutual', count: 3 })
  assert.equal(suggestedFrom({ username: 'x' }), null)
  assert.equal(suggestedFrom({ id: 'x' }), null)
  assert.equal(suggestedFrom(null), null)
  assert.deepEqual(suggestedFrom(item({ reason: { key: 'nonsense' }, famous: true }))!.reason, { key: 'popular' })
  assert.equal(suggestedFrom(item({ displayName: '' }))!.displayName, 'hana')
})

test('a private account never shows a story ring through a suggestion', () => {
  const pub = suggestedFrom(item({ hasActiveStory: true, storyAt: '2026-12-27T10:00:00Z' }))!
  assert.equal(pub.hasActiveStory, true); assert.equal(pub.storyAt, Date.parse('2026-12-27T10:00:00Z'))
  const priv = suggestedFrom(item({ hasActiveStory: true, isPrivate: true, storyAt: '2026-12-27T10:00:00Z' }))!
  assert.equal(priv.hasActiveStory, false); assert.equal(priv.storyAt, null)
})

test('paging never shows an account twice', () => {
  const a = suggestedFrom(item({ id: 'a', username: 'a' }))!
  const b = suggestedFrom(item({ id: 'b', username: 'b' }))!
  assert.deepEqual(appendUnique([a], [a, b]).map(s => s.id), ['a', 'b'])
})

test('a push focus moves that account first and leaves the list alone otherwise', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.deepEqual(focusFirst(list, 'c').map(s => s.id), ['c', 'a', 'b'])
  assert.deepEqual(focusFirst(list, 'a').map(s => s.id), ['a', 'b', 'c'])
  assert.deepEqual(focusFirst(list, 'gone').map(s => s.id), ['a', 'b', 'c'])
  assert.deepEqual(focusFirst(list, undefined).map(s => s.id), ['a', 'b', 'c'])
})
