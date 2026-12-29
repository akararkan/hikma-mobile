/* The step guard, resume and Back rules. Run: npm run test:signup */
import test from 'node:test'
import assert from 'node:assert/strict'
import { AFTER_SECURE_ROUTE, goAfterSecure } from '../afterSecure.ts'
import { EMPTY, IDENTITY_STEPS, ROUTES, TOTAL_STEPS, backRoute, currentStep, doneBefore, guard, positionOf, routeForSnapshot, withDone } from '../flow.ts'
import { createSignupVault, decideResume } from '../resume.ts'

const withSession = (done, extra = {}) => ({ ...EMPTY, hasSession: true, done, ...extra })

test('the progress shows all 11 steps; steps 1 to 6 sit at 1 to 6', () => {
  assert.equal(TOTAL_STEPS, 11)
  assert.deepEqual(IDENTITY_STEPS.map(s => positionOf(s).n), [1, 2, 3, 4, 5, 6])
  assert.ok(IDENTITY_STEPS.every(s => positionOf(s).total === 11))
})

test('without a session only the phone step (and the code step after a send) can be drawn', () => {
  assert.deepEqual(guard('phone', EMPTY), { allowed: true })
  assert.deepEqual(guard('otp', EMPTY), { allowed: false, redirect: ROUTES.phone })
  assert.deepEqual(guard('otp', { ...EMPTY, codeSent: true }), { allowed: true })
  for (const s of ['name', 'birthday', 'username', 'secure']) assert.deepEqual(guard(s, EMPTY), { allowed: false, redirect: ROUTES.phone })
  assert.deepEqual(guard('name', { ...EMPTY, codeSent: true }), { allowed: false, redirect: ROUTES.otp })
})

test('a verified code opens the name step and nothing beyond it (no skipping ahead)', () => {
  const s = withSession(['phone', 'otp'])
  assert.deepEqual(guard('name', s), { allowed: true })
  assert.deepEqual(guard('birthday', s), { allowed: false, redirect: ROUTES.name })
  assert.deepEqual(guard('username', s), { allowed: false, redirect: ROUTES.name })
  assert.deepEqual(guard('secure', s), { allowed: false, redirect: ROUTES.name })
  assert.deepEqual(guard('otp', s), { allowed: false, redirect: ROUTES.name })        // the code is spent: it is never asked twice
})

test('Back inside the identity steps is always possible: a finished step before the current one can be shown again', () => {
  const s = withSession(['phone', 'otp', 'name', 'birthday'])
  assert.equal(currentStep(s), 'username')
  for (const step of ['name', 'birthday', 'username']) assert.deepEqual(guard(step, s), { allowed: true })
  assert.deepEqual(guard('secure', s), { allowed: false, redirect: ROUTES.username })
})

test('once the account exists every identity step is closed for good', () => {
  const s = withSession(['phone', 'otp', 'name', 'birthday', 'username', 'secure'], { hasSession: false })
  assert.equal(currentStep(s), 'after')
  for (const step of IDENTITY_STEPS) assert.deepEqual(guard(step, s), { allowed: false, redirect: AFTER_SECURE_ROUTE })
  assert.equal(routeForSnapshot(s), AFTER_SECURE_ROUTE)
})

test('under 13 (blocked) closes every step and points at the stop screen, with no way back', () => {
  const s = { ...EMPTY, blocked: true }
  assert.equal(currentStep(s), 'blocked')
  for (const step of IDENTITY_STEPS) assert.deepEqual(guard(step, s), { allowed: false, redirect: ROUTES.blocked })
  assert.equal(backRoute('blocked'), null)
})

test('Back goes to the logical previous step; the first two and the name step ask first', () => {
  assert.equal(backRoute('otp'), ROUTES.phone)
  assert.equal(backRoute('birthday'), ROUTES.name)
  assert.equal(backRoute('username'), ROUTES.birthday)
  assert.equal(backRoute('secure'), ROUTES.username)
  assert.equal(backRoute('phone'), null)
  assert.equal(backRoute('name'), null)          // the frame asks "Use a different number?"
  assert.equal(backRoute('after'), null)
})

test('the server\'s resumeStep says which steps are already done', () => {
  assert.deepEqual(doneBefore('name'), ['phone', 'otp'])
  assert.deepEqual(doneBefore('birthday'), ['phone', 'otp', 'name'])
  assert.deepEqual(doneBefore('username'), ['phone', 'otp', 'name', 'birthday'])
  assert.deepEqual(doneBefore('secure'), ['phone', 'otp', 'name', 'birthday', 'username'])
  assert.deepEqual(withDone(['otp', 'phone'], 'name', 'name'), ['phone', 'otp', 'name'])
})

test('resume: every outcome of the stored id and the server answer', () => {
  const view = { resumeStep: 'username', first: 'Aso', last: null, username: null, expiresAt: null }
  assert.deepEqual(decideResume(null, null), { kind: 'fresh' })
  assert.deepEqual(decideResume('', null), { kind: 'fresh' })
  const r = decideResume('s-1', { ok: true, value: view })
  assert.equal(r.kind, 'resume')
  assert.equal(r.step, 'username')
  assert.deepEqual(r.done, ['phone', 'otp', 'name', 'birthday'])
  assert.deepEqual(decideResume('s-1', { ok: false, failure: { kind: 'api', status: 410, code: 'SIGNUP_SESSION_EXPIRED', details: null } }), { kind: 'expired' })
  assert.deepEqual(decideResume('s-1', { ok: false, failure: { kind: 'api', status: 404, code: '', details: null } }), { kind: 'expired' })
  assert.deepEqual(decideResume('s-1', { ok: false, failure: { kind: 'offline' } }), { kind: 'offline' })
})

test('a resumed session lands on the step the server named, and later steps stay closed', () => {
  const r = decideResume('s-1', { ok: true, value: { resumeStep: 'birthday', first: 'A', last: null, username: null, expiresAt: null } })
  const snap = { ...EMPTY, hasSession: true, done: r.done }
  assert.equal(routeForSnapshot(snap), ROUTES.birthday)
  assert.deepEqual(guard('username', snap), { allowed: false, redirect: ROUTES.birthday })
})

test('the vault keeps one session id and one install id; the install id is made once and is long enough', () => {
  const kv = new Map()
  let n = 0
  const vault = createSignupVault({ get: k => kv.get(k) ?? null, set: (k, v) => kv.set(k, v), remove: k => kv.delete(k) }, () => `install-${'x'.repeat(30)}-${++n}`)
  assert.equal(vault.sessionId(), null)
  vault.keepSession('s-9')
  assert.equal(vault.sessionId(), 's-9')
  vault.forgetSession()
  assert.equal(vault.sessionId(), null)
  const d = vault.deviceId()
  assert.ok(d.length >= 16)
  assert.equal(vault.deviceId(), d)                      // stable
  assert.equal(n, 1)                                      // generated once
  kv.set('nibras.signup.install', 'short')                // a damaged value is replaced, not trusted
  assert.notEqual(vault.deviceId(), 'short')
})

test('goAfterSecure is the one hand-off: it replaces to step 7 (interests), or to the step the server names', () => {
  const seen = []
  goAfterSecure({ replace: href => seen.push(href) }, 'interests')
  assert.deepEqual(seen, [AFTER_SECURE_ROUTE])
  assert.equal(AFTER_SECURE_ROUTE, '/(auth)/sign-up/interests')
  goAfterSecure({ replace: href => seen.push(href) }, 'something-new')           // unknown: the first step, never a dead end
  assert.equal(seen[1], '/(auth)/sign-up/interests')
})
