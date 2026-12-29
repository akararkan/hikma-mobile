/* The public link (copy / OS share are OPEN), and the tag gate target. Run by `npm run test:guest`. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildIntent, decideAction, GUEST } from '@nibras/guest-core'
import { publicLink } from '../publicLink.ts'
import { tagTargetKey } from '../tagKey.ts'
import { planFor } from '../replay.ts'
import { createGatePort } from '../../../../shared/session/gatePortCore.ts'

const O = 'https://nibras.example'

test('public links: reel, post and profile shapes, built on the phone', () => {
  assert.equal(publicLink(O, { kind: 'reel', id: 'r1' }), 'https://nibras.example/reels/r1')
  assert.equal(publicLink(O + '/', { kind: 'post', id: 'abc-123' }), 'https://nibras.example/p/abc-123')
  assert.equal(publicLink(O, { kind: 'profile', username: 'aso.karim', id: 'u1' }), 'https://nibras.example/u/aso.karim')
})

test('public links: a hostile id, username or origin gives no link', () => {
  for (const s of [{ kind: 'reel', id: '../x' }, { kind: 'reel', id: 'a/b' }, { kind: 'post', id: '' }, { kind: 'post', id: 'x'.repeat(80) }, { kind: 'profile', username: 'ADMIN', id: 'u' }, { kind: 'profile', username: '..', id: 'u' }, { kind: 'reel', id: 'a?b=c' }]) {
    assert.equal(publicLink(O, s), null, JSON.stringify(s))
  }
  for (const o of ['', 'http://nibras.example', 'javascript:1', 'https://evil.test/path', 'https://a b', null, undefined, 7]) assert.equal(publicLink(o, { kind: 'reel', id: 'r1' }), null, String(o))
})

test('share_link and copy_link are open actions; only sending in-app is gated', () => {
  assert.equal(decideAction(GUEST, 'share_link').kind, 'allow')
  assert.equal(decideAction(GUEST, 'copy_link').kind, 'allow')
  const calls = []
  const port = createGatePort({ isSignedIn: () => false }); port.setGateHandler(r => calls.push(r))
  assert.equal(port.requireAccount('copy_link'), true)
  assert.equal(port.requireAccount('share_link'), true)
  assert.equal(calls.length, 0)
  assert.equal(port.requireAccount('share_to_chat', { kind: 'reel', id: 'r1' }), false)
  assert.equal(calls[0].copy, 'gate.share')
})

test('tag gate target: ASCII tags are their own key, others get a stable safe key, bad input none', () => {
  assert.equal(tagTargetKey('travel'), 'travel')
  assert.equal(tagTargetKey('#travel'), 'travel')
  for (const tag of ['سفر', 'گەشت', 'café', 'a b', 'x.y']) {
    const k = tagTargetKey(tag)
    assert.match(k, /^[A-Za-z0-9_-]{1,64}$/, tag)
    assert.equal(tagTargetKey(tag), k, 'stable')
  }
  assert.notEqual(tagTargetKey('سفر'), tagTargetKey('گەشت'))
  for (const bad of ['', '#', '   ', 'x'.repeat(51), null, undefined, 7]) assert.equal(tagTargetKey(bad), null, String(bad))
})

test('follow on a tag is gated, kept as an intent, and returns to the tag page (nothing is performed)', () => {
  const calls = []
  const port = createGatePort({ isSignedIn: () => false }); port.setGateHandler(r => calls.push(r))
  for (const tag of ['travel', 'سفر']) {
    const key = tagTargetKey(tag)
    assert.equal(port.requireAccount('follow', { kind: 'tag', id: key }), false)
    const returnTo = `/tags/${encodeURIComponent(tag)}`
    const r = buildIntent('follow', { kind: 'tag', id: key }, returnTo, Date.now())
    assert.ok(r.ok, tag)
    const plan = planFor({ kind: 'intent', intent: r.value })
    assert.equal(plan.step, null)
    assert.equal(plan.href, returnTo)
  }
  assert.equal(calls.length, 2)
})
