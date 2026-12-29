/* Every error code, rule code and limit reason has a friendly sentence; none is ever shown raw. Run: npm run test:signup */
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  API_ERROR_CODES, LIMIT_WHYS, describeFailure, isBlocked, isExpired, isStepOrder, limitMsg,
  nameFieldOf, nameMsg, passwordMsg, usernameMsg, birthdayMsg,
} from '../errors.ts'
import { SIGNUP_PLURALS, SIGNUP_STRINGS, hasSignupCountKey, hasSignupKey, st, stCount } from '../strings.ts'

const API_MD = '/Users/khi/Documents/nibras-backend/docs/signup/API.md'
const api = (code, details = null, status = 400) => ({ kind: 'api', status, code, details })
const known = (m) => hasSignupKey(m.key) || hasSignupCountKey(m.key)
const sentence = (m) => hasSignupCountKey(m.key) ? stCount('en', m.key, m.count ?? 0) : st('en', m.key)

test('every errorCode in docs/signup/API.md maps to a real sentence', () => {
  for (const code of API_ERROR_CODES) {
    const m = describeFailure(api(code, code === 'SIGNUP_RATE_LIMITED' ? { why: 'locked' } : null))
    assert.ok(known(m), `${code} has no string`)
    assert.ok(sentence(m).length > 5, code)
  }
})

test('the list above is the list in API.md (when the backend repo is next door)', { skip: !existsSync(API_MD) }, () => {
  const doc = readFileSync(API_MD, 'utf8')
  const codes = new Set(doc.match(/SIGNUP_[A-Z_]+/g) ?? [])
  for (const c of codes) assert.ok(API_ERROR_CODES.includes(c), `${c} is in API.md but not in API_ERROR_CODES`)
})

test('offline and unknown failures read as plain sentences', () => {
  assert.equal(sentence(describeFailure({ kind: 'offline' })), st('en', 'signup.err.offline'))
  assert.equal(sentence(describeFailure(api('SOMETHING_NEW', null, 500))), st('en', 'signup.err.generic'))
  assert.equal(sentence(describeFailure(api('', null, 429))), st('en', 'signup.limit.default'))
})

test('every `why` the OTP limit can give has its own line, and the wait is passed on', () => {
  for (const why of LIMIT_WHYS) assert.ok(hasSignupKey(`signup.limit.${why}`), why)
  assert.deepEqual(limitMsg('locked', 90000), { key: 'signup.limit.locked', retryAfterMs: 90000 })
  assert.deepEqual(limitMsg('nope'), { key: 'signup.limit.default' })
  assert.deepEqual(describeFailure(api('SIGNUP_RATE_LIMITED', { why: 'too_soon', retryAfterMs: 5000 }, 429)), { key: 'signup.limit.too_soon', retryAfterMs: 5000 })
})

test('the wrong-code answer counts the tries left (plural row)', () => {
  const m = describeFailure(api('SIGNUP_CODE_INVALID', { attemptsLeft: 1 }))
  assert.deepEqual(m, { key: 'signup.code.err.attemptsLeft', count: 1 })
  assert.match(sentence(m), /1 try left/)
  assert.match(sentence({ key: m.key, count: 4 }), /4 tries left/)
  assert.equal(describeFailure(api('SIGNUP_CODE_INVALID')).key, 'signup.code.err.invalid')
})

test('phone refusals: not a mobile, not a number, country', () => {
  assert.equal(describeFailure(api('SIGNUP_PHONE_INVALID', { code: 'not_mobile' })).key, 'signup.phone.err.not_mobile')
  assert.equal(describeFailure(api('SIGNUP_PHONE_INVALID', { code: 'invalid' })).key, 'signup.phone.err.invalid')
  assert.equal(describeFailure(api('SIGNUP_COUNTRY_UNSUPPORTED')).key, 'signup.phone.err.country')
})

test('server sub-codes route to the right sentence and the right name box', () => {
  assert.equal(describeFailure(api('SIGNUP_NAME_INVALID', { code: 'first:too_long' })).key, 'signup.name.err.too_long')
  assert.equal(nameFieldOf(api('SIGNUP_NAME_INVALID', { code: 'last:bad_char' })), 'last')
  assert.equal(nameFieldOf(api('SIGNUP_NAME_INVALID', { code: 'first:empty' })), 'first')
  assert.equal(describeFailure(api('SIGNUP_BIRTHDATE_INVALID', { code: 'future' })).key, 'signup.birthday.err.future')
  assert.equal(describeFailure(api('SIGNUP_USERNAME_INVALID', { code: 'reserved' })).key, 'signup.username.err.reserved')
  assert.equal(describeFailure(api('SIGNUP_PASSWORD_INVALID', { code: 'common' })).key, 'signup.password.err.common')
  /* a code the app has never heard of still gets a sentence */
  for (const f of [nameMsg('first:wat'), usernameMsg('wat'), passwordMsg('wat'), birthdayMsg('wat')]) assert.ok(known(f))
})

test('step helpers read the answers that move the person on', () => {
  assert.ok(isBlocked(api('SIGNUP_BLOCKED', null, 403)))
  assert.ok(isExpired(api('SIGNUP_SESSION_EXPIRED', null, 410)))
  assert.ok(isExpired(api('', null, 410)))
  assert.ok(isStepOrder(api('SIGNUP_STEP_ORDER', null, 409)))
  assert.ok(!isBlocked({ kind: 'offline' }) && !isExpired({ kind: 'offline' }))
})

/* ---- signup-core: every refusal code it can give has a sentence in the right family ---- */
const CORE = readFileSync(fileURLToPath(new URL('../../../../../packages/signup-core/src/signup.ts', import.meta.url)), 'utf8')
const codesIn = (fn) => {
  const at = CORE.indexOf(`export function ${fn}(`)
  assert.ok(at >= 0, `${fn} not found in signup-core`)
  const rest = CORE.slice(at + 10)
  const next = rest.search(/\nexport /)
  return [...new Set([...rest.slice(0, next < 0 ? undefined : next).matchAll(/fail\('([a-z_]+)'\)/g)].map(m => m[1]))]
}

test('every code validateNamePart can refuse with has a name sentence (no raw codes)', () => {
  const codes = codesIn('validateNamePart')
  assert.ok(codes.length >= 7)
  for (const c of codes) assert.ok(hasSignupKey(`signup.name.err.${c}`), `name code "${c}" has no string`)
})
test('every code validateUsername can refuse with has a username sentence', () => {
  const codes = codesIn('validateUsername')
  assert.ok(codes.length >= 8)
  for (const c of codes) assert.ok(hasSignupKey(`signup.username.err.${c}`), `username code "${c}" has no string`)
})
test('every code validatePassword can refuse with has a password sentence', () => {
  const codes = codesIn('validatePassword')
  assert.ok(codes.length >= 5)
  for (const c of codes) assert.ok(hasSignupKey(`signup.password.err.${c}`), `password code "${c}" has no string`)
})
test('every code checkBirthDate can refuse with has a birthday sentence', () => {
  for (const c of codesIn('checkBirthDate')) assert.ok(hasSignupKey(`signup.birthday.err.${c}`), `birthday code "${c}" has no string`)
  assert.ok(hasSignupKey('signup.birthday.err.incomplete'))
})
test('every `why` decideOtpSend can give is a LIMIT_WHYS entry', () => {
  const src = CORE.slice(CORE.indexOf('export function decideOtpSend'))
  const whys = [...new Set([...src.matchAll(/why: '([a-z_]+)'/g)].map(m => m[1]))]
  assert.ok(whys.length >= 8)
  for (const w of whys) assert.ok(LIMIT_WHYS.includes(w), `why "${w}" is not in LIMIT_WHYS`)
})

test('the English lines never show a raw code, a placeholder gap or an unfinished sentence', () => {
  const all = [
    ...Object.entries(SIGNUP_STRINGS).map(([k, r]) => [k, r.en]),
    ...Object.entries(SIGNUP_PLURALS).flatMap(([k, r]) => Object.entries(r.en).map(([f, v]) => [`${k}.${f}`, v])),
  ]
  for (const [key, text] of all) {
    assert.ok(text.trim().length > 0, key)
    assert.ok(!/SIGNUP_|[a-z]+_[a-z]+_?[a-z]*\b/.test(text.replace(/\{\{\w+\}\}/g, '')), `${key} looks like it holds a code: ${text}`)
    assert.ok(!/\bundefined\b|\bnull\b|\[object/.test(text), key)
    const params = [...text.matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1])
    for (const p of params) assert.ok(['n', 'total', 'number', 'time', 'name', 'count', 'dial', 'code'].includes(p), `${key}: unexpected {{${p}}}`)
  }
})
