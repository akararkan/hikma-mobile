/* The gate port: the one question every write asks first (docs/guest/BRIEF.md 4.3). Run by `npm run test:guest`. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { GATED_ACTIONS, OPEN_ACTIONS } from '@nibras/guest-core'
import { createGatePort } from '../gatePortCore.ts'
import { GUEST_STRINGS } from '../../../features/guest/lib/strings.ts'

const targetFor = action => {
  const kind = GATED_ACTIONS[action].kinds[0]
  return kind ? { kind, id: 'abc123' } : null
}
const make = signedIn => {
  const calls = []
  const port = createGatePort({ isSignedIn: () => signedIn })
  port.setGateHandler(r => calls.push(r))
  return { port, calls }
}

test('all 16 gated actions: a guest is stopped and the sheet is asked for, once, with the action, its copy and its target', () => {
  const actions = Object.keys(GATED_ACTIONS)
  assert.equal(actions.length, 16)
  for (const action of actions) {
    const { port, calls } = make(false)
    assert.equal(port.requireAccount(action, targetFor(action)), false, action)
    assert.equal(calls.length, 1, action)
    assert.equal(calls[0].action, action)
    assert.equal(calls[0].copy, GATED_ACTIONS[action].copy)
    assert.ok(Object.hasOwn(GUEST_STRINGS, calls[0].copy), `${action}: ${calls[0].copy} has a string`)
    assert.deepEqual(calls[0].target, targetFor(action))
  }
})

test('all 16 gated actions: a member passes straight through and no sheet is asked for', () => {
  for (const action of Object.keys(GATED_ACTIONS)) {
    const { port, calls } = make(true)
    assert.equal(port.requireAccount(action, targetFor(action)), true, action)
    assert.equal(calls.length, 0, action)
  }
})

test('open actions are allowed for a guest and never open a sheet', () => {
  for (const action of OPEN_ACTIONS) {
    const { port, calls } = make(false)
    assert.equal(port.requireAccount(action), true, action)
    assert.equal(calls.length, 0, action)
  }
})

test('an action nobody listed is refused for everybody and opens no sheet', () => {
  for (const signedIn of [false, true]) {
    const { port, calls } = make(signedIn)
    for (const bad of ['launch_rocket', '', 'LIKE', 'like ', '__proto__', 'constructor', null, undefined, 7]) {
      assert.equal(port.requireAccount(bad, { kind: 'reel', id: 'abc' }), false, String(bad))
    }
    assert.equal(calls.length, 0)
  }
})

test('a bad target (a kind the action does not take, or an unsafe id) stops a guest without a sheet; a member is not blocked by the shape of an id', () => {
  const guest = make(false)
  assert.equal(guest.port.requireAccount('like', { kind: 'profile', id: 'abc' }), false)
  assert.equal(guest.port.requireAccount('like', { kind: 'reel', id: '../x' }), false)
  assert.equal(guest.port.requireAccount('like', null), false)
  assert.equal(guest.port.requireAccount('create', { kind: 'reel', id: 'abc' }), false)
  assert.equal(guest.calls.length, 0)
  const member = make(true)
  assert.equal(member.port.requireAccount('like', { kind: 'reel', id: '../x' }), true)
})

test('a handler that throws, or no handler at all, never turns into a write', () => {
  const port = createGatePort({ isSignedIn: () => false })
  assert.equal(port.requireAccount('like', { kind: 'reel', id: 'abc' }), false)
  port.setGateHandler(() => { throw new Error('sheet broke') })
  assert.equal(port.requireAccount('like', { kind: 'reel', id: 'abc' }), false)
  port.setGateHandler(null)
  assert.equal(port.requireAccount('follow', { kind: 'profile', id: 'u1' }), false)
})

test('the answer follows the session as it changes (sign-up flips the same port)', () => {
  let signedIn = false
  const port = createGatePort({ isSignedIn: () => signedIn })
  assert.equal(port.requireAccount('save', { kind: 'post', id: 'p1' }), false)
  signedIn = true
  assert.equal(port.requireAccount('save', { kind: 'post', id: 'p1' }), true)
})
