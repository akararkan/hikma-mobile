/* The guest string tables: every gate key exists, English only, nothing empty. Run by `npm run test:guest`. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { GATED_ACTIONS } from '@nibras/guest-core'
import { GUEST_STRINGS, GUEST_PLURALS, gt, gtCount, guestLang, hasGuestKey } from '../strings.ts'

test('every gate message named by the core exists, and the sheet has its fixed lines', () => {
  for (const [action, rule] of Object.entries(GATED_ACTIONS)) assert.ok(hasGuestKey(rule.copy), `${action} -> ${rule.copy}`)
  for (const k of ['gate.title.sub', 'gate.cta.signup', 'gate.cta.login', 'gate.cta.later', 'gate.nudge', 'gate.generic', 'gate.a11y.title']) assert.ok(hasGuestKey(k), k)
})

test('the brief\'s gate wording, word for word', () => {
  assert.equal(gt('en', 'gate.like'), 'Sign up to like this')
  assert.equal(gt('en', 'gate.follow'), 'Sign up to follow')
  assert.equal(gt('en', 'gate.save'), 'Sign up to save this')
  assert.equal(gt('en', 'gate.comment'), 'Sign up to join the conversation')
  assert.equal(gt('en', 'gate.share'), 'Sign up to send this to a friend')
  assert.equal(gt('en', 'gate.message'), 'Sign up to send a message')
  assert.equal(gt('en', 'gate.buy'), 'Sign up to buy')
  assert.equal(gt('en', 'gate.story'), 'Sign up to watch stories')
  assert.equal(gt('en', 'gate.cta.signup'), 'Create account')
  assert.equal(gt('en', 'gate.cta.login'), 'Log in')
  assert.equal(gt('en', 'gate.cta.later'), 'Not now')
})

test('English only, by the owner\'s choice: no row carries ar / ckb / kmr, and every row has a real English line', () => {
  for (const [k, row] of Object.entries(GUEST_STRINGS)) {
    assert.equal(typeof row.en, 'string', k)
    assert.ok(row.en.trim().length > 0, k)
    assert.deepEqual(Object.keys(row).filter(l => l !== 'en'), [], `${k} has a translation draft`)
    assert.ok(!/[\u0600-\u06FF]/.test(row.en), `${k} has Arabic script`)
  }
  for (const [k, row] of Object.entries(GUEST_PLURALS)) {
    assert.ok(row.en.other.includes('{{count}}'), k)
    assert.deepEqual(Object.keys(row).filter(l => l !== 'en'), [], k)
  }
})

test('another language shows the English line (no gap, no crash)', () => {
  for (const lang of ['ar', 'ckb', 'kmr']) assert.equal(gt(lang, 'gate.like'), gt('en', 'gate.like'))
  assert.equal(guestLang('ar-IQ'), 'ar'); assert.equal(guestLang('ckb'), 'ckb'); assert.equal(guestLang(undefined), 'en')
})

test('counts and parameters', () => {
  assert.equal(gtCount('en', 'profile.followers', 1), '1 follower')
  assert.equal(gtCount('en', 'profile.followers', 2500), '2500 followers')
  assert.equal(gt('en', 'net.wait', { seconds: 7 }), 'Please wait 7 seconds')
})

test('the copy never promises something the app does not do', () => {
  const all = Object.values(GUEST_STRINGS).map(r => r.en).join(' ').toLowerCase()
  for (const banned of ['free forever', 'limited time', 'hurry', 'last chance', 'you must', 'blocked', 'upgrade']) assert.ok(!all.includes(banned), banned)
})
