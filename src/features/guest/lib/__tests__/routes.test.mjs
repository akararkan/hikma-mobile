/* The two route languages, the guest route guard and the gate sheet's one-at-a-time rule. Run by `npm run test:guest`. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { appHrefOfCore, coreOfAppPath, guestAccess } from '../routeMap.ts'
import { createGateState, REOPEN_GUARD_MS } from '../gateState.ts'

test('core path -> in-app route', () => {
  const cases = {
    '/reels': '/(app)/(tabs)/reels', '/home': '/(app)/(tabs)', '/explore': '/(app)/(tabs)/explore', '/chats': '/(app)/(tabs)/chat', '/me': '/(app)/(tabs)/profile',
    '/reels/r1': '/reels/r1', '/p/abc': '/post/abc', '/u/aryan': '/u/aryan', '/tags/travel': '/tags/travel',
    '/about': '/settings/about', '/terms': '/policies/terms', '/privacy': '/policies/privacy', '/help': '/help',
    '/p/abc?focus=comment': '/post/abc?focus=comment', '/shop': '/content-unavailable',
  }
  for (const [core, app] of Object.entries(cases)) assert.equal(appHrefOfCore(core), app, core)
})

test('hostile or unknown core paths have no in-app route', () => {
  for (const bad of ['https://evil.test', '//evil.test', '/reels/../chats', '/reels/a%2Fb', '/nope', '', null, 7, 'javascript:1', '/p/' + 'a'.repeat(80)]) assert.equal(appHrefOfCore(bad), null, String(bad))
})

test('route guard: public screens are open, account screens are gated and remember where to come back, shop and store are "not available"', () => {
  const open = ['/', '/explore', '/reels', '/reels/r1', '/reels/comments/r1', '/post/abc', '/p/abc', '/u/aryan', '/tags/travel', '/help', '/about', '/terms', '/privacy', '/policies/terms', '/policies/guidelines', '/settings/about', '/content-unavailable']
  for (const p of open) assert.equal(guestAccess(p).verdict, 'open', p)
  const gated = ['/chat', '/chat/c1', '/profile', '/profile/edit', '/activity', '/notifications', '/saved', '/settings', '/settings/security', '/compose', '/create', '/create/reel/record',
    '/reels/compose', '/reels/watched', '/reels/remix/r1', '/reels/author/u1', '/post/abc/edit', '/post/abc/comment/c1', '/story/u1', '/admin', '/research', '/qna', '/close-friends', '/liked', '/mentions', '/sounds', '/something-new']
  for (const p of gated) assert.equal(guestAccess(p).verdict, 'gate', p)
  assert.equal(guestAccess('/chat').returnTo, '/chats')
  assert.equal(guestAccess('/profile').returnTo, '/me')
  assert.equal(guestAccess('/post/abc/edit').returnTo, '/p/abc')
  for (const p of ['/shop', '/shop/p1', '/store/s1']) assert.equal(guestAccess(p).verdict, 'unavailable', p)
})

test('route guard fails closed on anything that is not a path', () => {
  for (const bad of [null, undefined, 7, {}, '', 'reels', 'https://evil.test/reels']) assert.equal(guestAccess(bad).verdict, 'gate', String(bad))
  assert.equal(guestAccess('//evil.test').returnTo, '/reels')
})

test('in-app path -> the core path a gate returns to', () => {
  assert.equal(coreOfAppPath('/reels/r1'), '/reels/r1')
  assert.equal(coreOfAppPath('/post/abc'), '/p/abc')
  assert.equal(coreOfAppPath('/u/aryan'), '/u/aryan')
  assert.equal(coreOfAppPath('/explore'), '/explore')
  assert.equal(coreOfAppPath('/'), '/home')
  assert.equal(coreOfAppPath(undefined), '/reels')
})

const view = (action = 'like', id = 'r1') => ({ source: 'action', action, target: { kind: 'reel', id }, copy: 'gate.like', returnTo: '/reels/r1' })

test('gate state: a double tap opens ONE sheet', () => {
  const g = createGateState(() => 0)
  assert.equal(g.request(view()), true)
  assert.equal(g.request(view()), false)
  assert.equal(g.request(view('follow')), false, 'any second request while open is ignored')
})

test('gate state: after "Not now" the same thing does not come straight back, a different thing can', () => {
  let now = 1000
  const g = createGateState(() => now)
  g.request(view()); g.close()
  assert.equal(g.request(view()), false)
  assert.equal(g.request(view('like', 'r2')), true, 'another reel is another thing')
  g.close()
  now += REOPEN_GUARD_MS
  assert.equal(g.request(view()), true, 'after the guard time it may ask again')
})

test('gate state: leaving for sign-up clears the guard', () => {
  const g = createGateState(() => 5)
  g.request(view()); g.leave()
  assert.equal(g.current(), null)
  assert.equal(g.request(view()), true)
})
