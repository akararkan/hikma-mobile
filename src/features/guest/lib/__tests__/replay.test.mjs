/* After sign-up: what is performed (4 actions), what only navigates (the rest), and how a step runs. Run by `npm run test:guest`. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { GATED_ACTIONS, buildIntent } from '@nibras/guest-core'
import { planFor, runStep, inSetupFlow } from '../replay.ts'

const T0 = Date.UTC(2026, 11, 29)
const targetFor = action => { const kind = GATED_ACTIONS[action].kinds[0]; return kind ? { kind, id: 'abc123' } : null }
const intentOf = (action, returnTo = '/p/abc123', target = targetFor(action)) => {
  const r = buildIntent(action, target, returnTo, T0)
  assert.ok(r.ok, `${action}: ${JSON.stringify(r)}`)
  return { kind: 'intent', intent: r.value }
}

test('only like, comment_like, follow and save are PERFORMED; the other 12 only navigate', () => {
  const performed = []
  for (const action of Object.keys(GATED_ACTIONS)) {
    const plan = planFor(intentOf(action, action === 'comment_like' ? '/p/abc123' : '/p/abc123', action === 'follow' ? { kind: 'profile', id: 'u1' } : undefined))
    if (plan.step) performed.push(action)
  }
  assert.deepEqual(performed.sort(), ['comment_like', 'follow', 'like', 'save'])
})

test('buy, message, report, block, comment, share, story, create are NEVER performed after sign-up', () => {
  for (const action of ['buy', 'add_to_cart', 'message', 'contact_seller', 'report', 'block', 'mute', 'comment', 'reply', 'share_to_chat', 'story_view', 'create']) {
    assert.equal(planFor(intentOf(action)).step, null, action)
  }
})

test('each performed action maps to its own step and its own target', () => {
  assert.deepEqual(planFor(intentOf('like', '/reels/r9', { kind: 'reel', id: 'r9' })).step, { type: 'like', id: 'r9' })
  assert.deepEqual(planFor(intentOf('save', '/p/p9', { kind: 'post', id: 'p9' })).step, { type: 'save', kind: 'post', id: 'p9' })
  assert.deepEqual(planFor(intentOf('follow', '/u/aryan', { kind: 'profile', id: 'u7' })).step, { type: 'follow', id: 'u7' })
  assert.deepEqual(planFor(intentOf('comment_like', '/p/p9', { kind: 'comment', id: 'c5' })).step, { type: 'comment_like', postId: 'p9', commentId: 'c5' })
  assert.deepEqual(planFor(intentOf('comment_like', '/reels/r9', { kind: 'comment', id: 'c5' })).step, { type: 'comment_like', postId: 'r9', commentId: 'c5' })
})

test('a follow of a tag or a store, and a comment like with no post to find, are not performed', () => {
  assert.equal(planFor(intentOf('follow', '/tags/travel', { kind: 'tag', id: 'travel' })).step, null)
  assert.equal(planFor(intentOf('follow', '/reels', { kind: 'store', id: 's1' })).step, null)
  assert.equal(planFor(intentOf('comment_like', '/home', { kind: 'comment', id: 'c5' })).step, null)
})

test('navigation: the screen they were on, with ?focus= for the control that was wanted (nothing is activated)', () => {
  assert.equal(planFor(intentOf('comment', '/p/abc123')).href, '/post/abc123?focus=comment')
  assert.equal(planFor(intentOf('comment', '/reels/r1', { kind: 'reel', id: 'r1' })).href, '/reels/r1?focus=comment')
  assert.equal(planFor(intentOf('message', '/u/aryan', { kind: 'profile', id: 'u1' })).href, '/u/aryan?focus=message')
  assert.equal(planFor(intentOf('like', '/reels/r1', { kind: 'reel', id: 'r1' })).href, '/reels/r1')
  assert.equal(planFor({ kind: 'return', returnTo: '/chats' }).href, '/(app)/(tabs)/chat')
  assert.equal(planFor({ kind: 'return', returnTo: '/reels' }).step, null)
})

test('setup flow: nothing is replayed while the person is in sign-up or onboarding', () => {
  for (const p of ['/sign-up', '/sign-up/password', '/sign-up/verify-email', '/onboarding/interests', '/onboarding/follow']) assert.equal(inSetupFlow(p), true, p)
  for (const p of ['/', '/reels', '/sign-in', '/post/abc', '', null, undefined]) assert.equal(inSetupFlow(p), false, String(p))
})

const fake = (over = {}) => {
  const log = []
  const d = {
    like: async id => { log.push(['like', id]) }, unlike: async id => { log.push(['unlike', id]) },
    save: async (k, id) => { log.push(['save', k, id]) }, unsave: async (k, id) => { log.push(['unsave', k, id]) },
    follow: async id => { log.push(['follow', id]) }, unfollow: async id => { log.push(['unfollow', id]) },
    commentLiked: async () => false, toggleCommentLike: async (p, c) => { log.push(['toggle', p, c]) },
    ...over,
  }
  return { d, log }
}

test('runStep: like / save / follow call the signed-in endpoint once and hand back an Undo that reverses exactly that', async () => {
  for (const [step, call, undo] of [
    [{ type: 'like', id: 'p1' }, ['like', 'p1'], ['unlike', 'p1']],
    [{ type: 'save', kind: 'reel', id: 'r1' }, ['save', 'reel', 'r1'], ['unsave', 'reel', 'r1']],
    [{ type: 'follow', id: 'u1' }, ['follow', 'u1'], ['unfollow', 'u1']],
  ]) {
    const { d, log } = fake()
    const r = await runStep(step, d)
    assert.equal(r.done, true)
    assert.deepEqual(log, [call])
    await r.undo()
    assert.deepEqual(log, [call, undo])
  }
})

test('runStep: a comment like is a TOGGLE, so the state is read first: an already-liked comment is never unliked', async () => {
  const liked = fake({ commentLiked: async () => true })
  const r1 = await runStep({ type: 'comment_like', postId: 'p', commentId: 'c' }, liked.d)
  assert.equal(r1.done, true)
  assert.deepEqual(liked.log, [])
  await r1.undo()
  assert.deepEqual(liked.log, [], 'undo of "nothing was done" does nothing')

  const notLiked = fake()
  const r2 = await runStep({ type: 'comment_like', postId: 'p', commentId: 'c' }, notLiked.d)
  assert.deepEqual(notLiked.log, [['toggle', 'p', 'c']])
  await r2.undo()
  assert.deepEqual(notLiked.log, [['toggle', 'p', 'c'], ['toggle', 'p', 'c']])

  const unknown = fake({ commentLiked: async () => null })
  assert.deepEqual(await runStep({ type: 'comment_like', postId: 'p', commentId: 'c' }, unknown.d), { done: false })
  assert.deepEqual(unknown.log, [], 'a comment that cannot be found is not toggled blind')
})

test('runStep never throws: a failing endpoint is { done: false }', async () => {
  const { d } = fake({ like: async () => { throw new Error('429') }, commentLiked: async () => { throw new Error('boom') } })
  assert.deepEqual(await runStep({ type: 'like', id: 'x' }, d), { done: false })
  assert.deepEqual(await runStep({ type: 'comment_like', postId: 'p', commentId: 'c' }, d), { done: false })
})
