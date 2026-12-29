/* The small pure helpers behind the screens: phone, birthday, username, password, time, locale. Run: npm run test:signup */
import test from 'node:test'
import assert from 'node:assert/strict'
import { checkBirthParts, digitsOnly, todayUtc } from '../birthday.ts'
import { serverLocale } from '../locale.ts'
import { passwordHints } from '../password.ts'
import { checkPhone, defaultRegion, filterCountries, isolateLtr, orderCountries, phoneMsg, prettyNumber } from '../phone.ts'
import { clock, waitParts } from '../time.ts'
import { candidatesFor, localName, seedOf, statusOf } from '../username.ts'

const COUNTRIES = [
  { iso2: 'DE', name: 'Germany', dial: '49' }, { iso2: 'IQ', name: 'Iraq', dial: '964' }, { iso2: 'TR', name: 'Turkey', dial: '90' },
  { iso2: 'XX', name: 'Nowhere', dial: '999999' }, { iso2: 'US', name: 'United States', dial: '1' },
]

test('Iraq leads the country list; unknown countries are dropped; the rest keep their order', () => {
  assert.deepEqual(orderCountries(COUNTRIES).map(c => c.iso2), ['IQ', 'DE', 'TR', 'US'])
})
test('the default country is the phone\'s region when listed, Iraq otherwise', () => {
  const rows = orderCountries(COUNTRIES)
  assert.equal(defaultRegion('tr', rows), 'TR')
  assert.equal(defaultRegion('FR', rows), 'IQ')
  assert.equal(defaultRegion(null, rows), 'IQ')
  assert.equal(defaultRegion(undefined, rows), 'IQ')
})
test('the country search takes a name, a dial code or an ISO code', () => {
  assert.deepEqual(filterCountries(COUNTRIES, 'ger').map(c => c.iso2), ['DE'])
  assert.deepEqual(filterCountries(COUNTRIES, '+964').map(c => c.iso2), ['IQ'])
  assert.deepEqual(filterCountries(COUNTRIES, 'tr').map(c => c.iso2), ['TR'])
  assert.equal(filterCountries(COUNTRIES, '').length, COUNTRIES.length)
  assert.equal(filterCountries(COUNTRIES, 'zzz').length, 0)
})

test('E1: every way of typing the same Iraqi mobile becomes one cleaned number', () => {
  for (const typed of ['0750 123 4567', '+964 750 123 4567', '00964750 123 4567', '٠٧٥٠١٢٣٤٥٦٧', '+964 (0) 750 123 4567', '750-123-4567']) {
    const c = checkPhone(typed, 'IQ')
    assert.equal(c.ok, true, typed)
    assert.equal(c.e164, '+9647501234567', typed)
    assert.equal(c.pretty, '+964 750 123 4567')
  }
})
test('E1b: the library is the default parser: other countries are checked exactly, not just by length', () => {
  assert.equal(checkPhone('+90 532 123 45 67', 'IQ').ok, true)
  assert.deepEqual(checkPhone('+90 000 000 00 00', 'IQ'), { ok: false, code: 'invalid' })   // a plausible length, but no such range (the built-in parser would accept it)
  assert.deepEqual(checkPhone('0750 123 4567 ext 5', 'IQ'), { ok: false, code: 'invalid' })
})
test('E2 and typos: empty, not a number, a landline', () => {
  assert.deepEqual(checkPhone('   ', 'IQ'), { ok: false, code: 'empty' })
  assert.deepEqual(checkPhone('hello', 'IQ'), { ok: false, code: 'invalid' })
  assert.deepEqual(checkPhone('12', 'IQ'), { ok: false, code: 'invalid' })
  assert.deepEqual(checkPhone('0 1 234 5678', 'IQ'), { ok: false, code: 'not_mobile' })
  assert.equal(phoneMsg('not_mobile').key, 'signup.phone.err.not_mobile')
  assert.equal(phoneMsg('empty').key, 'signup.phone.err.empty')
})
test('the cleaned number is grouped by three and wrapped in isolates for right-to-left sentences', () => {
  assert.equal(prettyNumber('+4915112345678'), '+49 151 123 456 78')
  assert.equal(prettyNumber('garbage'), 'garbage')
  assert.equal(isolateLtr('+964 7'), '\u2066+964 7\u2069')
})

const NOW = Date.UTC(2026, 11, 29, 12)
test('birthday boxes become one date; Arabic-Indic digits work; nothing is guessed', () => {
  assert.equal(todayUtc(NOW), '2026-12-29')
  assert.equal(digitsOnly('٣٠ x۱'), '301')
  assert.deepEqual(checkBirthParts('5', '3', '2000', NOW), { ok: true, iso: '2000-03-05' })
  assert.deepEqual(checkBirthParts('٠٥', '٠٣', '٢٠٠٠', NOW), { ok: true, iso: '2000-03-05' })
  assert.deepEqual(checkBirthParts('', '3', '2000', NOW), { ok: false, code: 'incomplete' })
  assert.deepEqual(checkBirthParts('5', '3', '99', NOW), { ok: false, code: 'incomplete' })
  assert.deepEqual(checkBirthParts('31', '2', '2000', NOW), { ok: false, code: 'invalid_date' })
  assert.deepEqual(checkBirthParts('30', '12', '2026', NOW), { ok: false, code: 'future' })
  assert.deepEqual(checkBirthParts('1', '1', '1800', NOW), { ok: false, code: 'too_old' })
})
test('E10: 29 February is a real date in a leap year only; today and 13th-birthday day are not refused locally', () => {
  assert.equal(checkBirthParts('29', '2', '2000', NOW).ok, true)
  assert.equal(checkBirthParts('29', '2', '2001', NOW).code, 'invalid_date')
  assert.equal(checkBirthParts('29', '12', '2026', NOW).ok, true)     // born today: the SERVER answers under-13 (so it can start the 24 h block)
  assert.equal(checkBirthParts('5', '5', '2020', NOW).ok, true)       // a 6-year-old date goes to the server too
})

test('usernames: the same cleaning as the server; capitals and @ are fine', () => {
  assert.deepEqual(localName('  '), { kind: 'empty' })
  assert.deepEqual(localName('@Aso.Karim'), { kind: 'valid', value: 'aso.karim' })
  assert.equal(localName('ab').kind, 'invalid')
  assert.equal(localName('ab').code, 'too_short')
  assert.equal(localName('aso karim').code, 'bad_char')
  assert.equal(localName('.aso').code, 'bad_edge')
  assert.equal(localName('a..b').code, 'double_dot')
  assert.equal(localName('123456').code, 'all_digits')
  assert.equal(localName('admin').code, 'reserved')
  assert.equal(localName('a.d.m.i.n').code, 'reserved')
  assert.equal(localName('nibras_fan').kind, 'valid')
  assert.ok(localName('ab').msg.key.startsWith('signup.username.err.'))
})
test('username candidates: the typed one first, all valid, at most 7, repeatable for one seed', () => {
  const a = candidatesFor('Aso', 'Karim', 'aso.k', seedOf('session-1'))
  assert.equal(a[0], 'aso.k')
  assert.ok(a.length <= 7 && a.length >= 3)
  assert.equal(new Set(a).size, a.length)
  assert.deepEqual(a, candidatesFor('Aso', 'Karim', 'aso.k', seedOf('session-1')))
  assert.ok(a.every(u => localName(u).kind === 'valid'))
  assert.ok(!candidatesFor('Aso', null, null, 1).includes(undefined))
})
test('username status reads the server list; taken, reserved and held look the same', () => {
  const check = { unavailable: [{ username: 'aso', why: 'taken' }, { username: 'admin', why: 'reserved' }, { username: 'held.one', why: 'held' }], suggestions: [] }
  assert.equal(statusOf('aso', check), 'unavailable')
  assert.equal(statusOf('admin', check), 'unavailable')
  assert.equal(statusOf('held.one', check), 'unavailable')
  assert.equal(statusOf('free.name', check), 'available')
})

const ctx = { username: 'aso.karim', names: ['Aso', 'Karim'], phoneDigits: '+9647501234567' }
test('password hints: length, identity and strength; no symbol is demanded', () => {
  assert.equal(passwordHints('', ctx).strength, 'none')
  assert.deepEqual([passwordHints('abc', ctx).lengthOk, passwordHints('abc', ctx).strength], [false, 'short'])
  assert.equal(passwordHints('abcdefgh', ctx).valid, true)
  assert.equal(passwordHints('abcdefgh', ctx).strength, 'okay')
  assert.equal(passwordHints('correct horse battery', ctx).strength, 'strong')
  assert.equal(passwordHints('correct horse battery', ctx).valid, true)
})
test('password hints: the name, the username and the phone digits are refused (and said so)', () => {
  for (const pw of ['my-aso.karim-pw', 'Karim is great', 'x1234567x']) {
    const h = passwordHints(pw, ctx)
    assert.equal(h.valid, false, pw)
    assert.equal(h.identityOk, false, pw)
    assert.equal(h.msg.key, 'signup.password.err.contains_identity')
  }
  assert.equal(passwordHints('aaaaaaaaaa', ctx).msg.key, 'signup.password.err.repeated')
  assert.equal(passwordHints('abc', ctx).msg.key, 'signup.password.err.too_short')
})
test('password hints: a pasted long password with spaces is fine; 129 characters is not', () => {
  assert.equal(passwordHints('  spaces are welcome here  ', ctx).valid, true)
  assert.equal(passwordHints('a1'.repeat(65), ctx).msg.key, 'signup.password.err.too_long')
})

test('wait times round up and pick a unit; the timer reads m:ss', () => {
  assert.deepEqual(waitParts(1), { key: 'signup.wait.seconds', count: 1 })
  assert.deepEqual(waitParts(45_000), { key: 'signup.wait.seconds', count: 45 })
  assert.deepEqual(waitParts(60_001), { key: 'signup.wait.minutes', count: 2 })
  assert.deepEqual(waitParts(30 * 60_000), { key: 'signup.wait.minutes', count: 30 })
  assert.deepEqual(waitParts(61 * 60_000), { key: 'signup.wait.hours', count: 2 })
  assert.deepEqual(waitParts(NaN), { key: 'signup.wait.seconds', count: 1 })
  assert.equal(clock(65_000), '1:05')
  assert.equal(clock(0), '0:00')
  assert.equal(clock(29_001), '0:30')
})

test('the account language sent to the server is AR, CKB or EN (Kurmanji maps to CKB for now)', () => {
  assert.equal(serverLocale('ar'), 'AR')
  assert.equal(serverLocale('ckb'), 'CKB')
  assert.equal(serverLocale('kmr'), 'CKB')
  assert.equal(serverLocale('en-GB'), 'EN')
  assert.equal(serverLocale(undefined), 'EN')
})
