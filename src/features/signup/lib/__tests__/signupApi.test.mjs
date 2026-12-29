/* The /signup/* client against a fake transport (no network, no React). Run: npm run test:signup */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSignupApi, failureOf } from '../../api/signupApi.ts'

/** A transport that records every call and answers from a script: `answer(method, path, body)` returns JSON or throws. */
function fake(answer) {
  const calls = []
  return { calls, call: async (method, path, body) => { calls.push({ method, path, body }); return answer(method, path, body) } }
}
const apiError = (status, code, details) => Object.assign(new Error(code), { status, code, details })

test('sendCode posts phone, region and device to /signup/phone and reads resendAfterMs', async () => {
  const t = fake(() => ({ sent: true, resendAfterMs: 30000 }))
  const r = await createSignupApi(t).sendCode({ phone: '+9647501234567', region: 'IQ', device: 'd'.repeat(20) })
  assert.deepEqual(r, { ok: true, value: { resendAfterMs: 30000 } })
  assert.deepEqual(t.calls, [{ method: 'POST', path: '/api/v1/signup/phone', body: { phone: '+9647501234567', region: 'IQ', device: 'd'.repeat(20) } }])
})

test('verifyCode: an existing account and a new session are told apart', async () => {
  const api = (answer) => createSignupApi(fake(() => answer))
  const a = { phone: '+9647501234567', region: 'IQ', code: '123456', device: 'x'.repeat(20) }
  assert.deepEqual(await api({ accountExists: true }).verifyCode(a), { ok: true, value: { kind: 'exists' } })
  assert.deepEqual(
    await api({ sessionId: 's-1', resumeStep: 'name', expiresAt: '2026-12-29T10:00:00Z' }).verifyCode(a),
    { ok: true, value: { kind: 'session', sessionId: 's-1', resumeStep: 'name', expiresAt: '2026-12-29T10:00:00Z' } },
  )
})

test('verifyCode sends the code as typed (the server cleans spaces and Arabic-Indic digits)', async () => {
  const t = fake(() => ({ accountExists: true }))
  await createSignupApi(t).verifyCode({ phone: '+9647501234567', region: 'IQ', code: '١٢٣ ٤٥٦', device: 'x'.repeat(20) })
  assert.equal(t.calls[0].path, '/api/v1/signup/otp/verify')
  assert.equal(t.calls[0].body.code, '١٢٣ ٤٥٦')
})

test('getSession reads the step and the names, never a birth date', async () => {
  const t = fake(() => ({ resumeStep: 'username', first: 'Aso', last: '', username: null, expiresAt: 'x', birthDate: '2000-01-01' }))
  const r = await createSignupApi(t).getSession('abc/def')
  assert.equal(t.calls[0].path, '/api/v1/signup/session/abc%2Fdef')          // the id is encoded into one path segment
  assert.deepEqual(r, { ok: true, value: { resumeStep: 'username', first: 'Aso', last: null, username: null, expiresAt: 'x' } })
  assert.ok(!JSON.stringify(r).includes('2000'))
})

test('deleteSession is a DELETE and answers true for a 204', async () => {
  const t = fake(() => null)
  assert.deepEqual(await createSignupApi(t).deleteSession('s-1'), { ok: true, value: true })
  assert.deepEqual(t.calls[0], { method: 'DELETE', path: '/api/v1/signup/session/s-1', body: undefined })
})

test('saveName leaves `last` out when there is none', async () => {
  const t = fake(() => ({ ok: true, full: 'Aso' }))
  const r = await createSignupApi(t).saveName({ sessionId: 's', first: 'Aso', last: null })
  assert.deepEqual(t.calls[0].body, { sessionId: 's', first: 'Aso' })
  assert.deepEqual(r, { ok: true, value: { full: 'Aso' } })
})

test('saveBirthday: ok with an age group, or blocked (under 13)', async () => {
  const run = (answer) => createSignupApi(fake(() => answer)).saveBirthday({ sessionId: 's', birthDate: '2010-05-05' })
  assert.deepEqual(await run({ ok: true, ageGroup: 'minor' }), { ok: true, value: { kind: 'ok', ageGroup: 'minor' } })
  assert.deepEqual(await run({ blocked: 'underage' }), { ok: true, value: { kind: 'blocked' } })
  assert.equal((await run({ ok: true, ageGroup: 'wizard' })).ok, false)       // a made-up group is a malformed answer
})

test('checkUsernames sends at most 7 candidates and reads unavailable + suggestions', async () => {
  const t = fake(() => ({ unavailable: [{ username: 'aso', why: 'taken' }, { nope: 1 }], suggestions: ['aso.karim', 7, 'asokarim'] }))
  const r = await createSignupApi(t).checkUsernames({ sessionId: 's', candidates: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'] })
  assert.equal(t.calls[0].body.candidates.length, 7)
  assert.deepEqual(r, { ok: true, value: { unavailable: [{ username: 'aso', why: 'taken' }], suggestions: ['aso.karim', 'asokarim'] } })
})

test('saveUsername and complete use the contract paths and bodies', async () => {
  const t = fake((m, p) => p.endsWith('/username') ? { ok: true, username: 'aso.karim', expiresAt: 'later' } : { accessToken: 'tok', refreshToken: 'ref', user: { id: 'u' }, nextStep: 'interests' })
  const api = createSignupApi(t)
  assert.deepEqual(await api.saveUsername({ sessionId: 's', username: 'aso.karim' }), { ok: true, value: { username: 'aso.karim', expiresAt: 'later' } })
  const c = await api.complete({ sessionId: 's', password: 'a long password', locale: 'EN' })
  assert.equal(c.ok, true)
  assert.equal(c.value.nextStep, 'interests')
  assert.equal(c.value.auth.accessToken, 'tok')
  assert.deepEqual(t.calls.map(x => [x.method, x.path]), [['PUT', '/api/v1/signup/username'], ['POST', '/api/v1/signup/complete']])
  assert.deepEqual(t.calls[1].body, { sessionId: 's', password: 'a long password', locale: 'EN' })
})

test('a transport error with a status becomes an api failure with its code and details', async () => {
  const t = fake(() => { throw apiError(400, 'SIGNUP_CODE_INVALID', { attemptsLeft: 3 }) })
  const r = await createSignupApi(t).verifyCode({ phone: 'p', region: 'IQ', code: '1', device: 'x'.repeat(20) })
  assert.deepEqual(r, { ok: false, failure: { kind: 'api', status: 400, code: 'SIGNUP_CODE_INVALID', details: { attemptsLeft: 3 } } })
})

test('a transport error with no status is offline; nothing ever throws out of the client', async () => {
  const t = fake(() => { throw new TypeError('Network request failed') })
  const api = createSignupApi(t)
  assert.deepEqual(await api.sendCode({ phone: 'p', region: 'IQ', device: 'd' }), { ok: false, failure: { kind: 'offline' } })
  assert.deepEqual(failureOf(null), { kind: 'offline' })
  assert.deepEqual(failureOf(undefined), { kind: 'offline' })
})

test('an answer that is not the contract shape is a failure, not a crash', async () => {
  for (const bad of [null, 'ok', [], {}, { sent: false }]) {
    const r = await createSignupApi(fake(() => bad)).sendCode({ phone: 'p', region: 'IQ', device: 'd' })
    assert.equal(r.ok, false)
  }
})

test('a 429 keeps its why and retryAfterMs in details', () => {
  const f = failureOf(apiError(429, 'SIGNUP_RATE_LIMITED', { why: 'too_soon', retryAfterMs: 20000 }))
  assert.deepEqual(f.details, { why: 'too_soon', retryAfterMs: 20000 })
})
