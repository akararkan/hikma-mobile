/* Steps 9: which contacts screen, what leaves the phone, how it is uploaded. Pure, with a fake network. Run: npm run test:signup */
import test from 'node:test'
import assert from 'node:assert/strict'
import { contactsAction } from '@nibras/signup-core'
import { buildUpload, numbersOf, permissionStatusOf, planContacts, STOP_REASONS, stopKey, uploadBatches, wantsEdges } from '../contactsFlow.ts'
import { ONBOARDING_STRINGS } from '../onboardingStrings.ts'

const granted = { status: 'granted', accessPrivileges: 'all' }
const limited = { status: 'granted', accessPrivileges: 'limited' }
const denied = { status: 'denied' }
const undetermined = { status: 'undetermined' }

/* ---------- which screen ---------- */
test('the explainer always comes first: no platform asks the OS before the person agreed', () => {
  for (const platform of ['ios', 'android']) for (const permission of [null, undetermined, granted, limited]) {
    for (const androidMode of ['picker', 'read_contacts']) {
      assert.equal(planContacts({ platform, permission, explainerAccepted: false, androidMode }), 'show_explainer', `${platform}/${permission?.status}/${androidMode}`)
    }
  }
})

test('iPhone: ask once, limited access is a normal success that offers more, denied is never asked again', () => {
  const plan = (permission, explainerAccepted = true) => planContacts({ platform: 'ios', permission, explainerAccepted })
  assert.equal(plan(undetermined), 'request_permission')
  assert.equal(plan(null), 'request_permission')
  assert.equal(plan(granted), 'sync')
  assert.equal(plan(limited), 'sync_and_offer_more')
  assert.equal(plan(denied), 'manual_with_settings_hint')
  assert.equal(plan(denied, false), 'manual_with_settings_hint')          // even before the explainer: no prompt, only the Settings hint
})

test('Android: the system picker first (no permission), "all contacts" only as an explicit mode, and a refusal falls back to the picker', () => {
  const plan = (permission, androidMode) => planContacts({ platform: 'android', permission, explainerAccepted: true, androidMode })
  assert.equal(plan(undetermined, 'picker'), 'open_picker')
  assert.equal(plan(null), 'open_picker')                                  // default mode is the picker
  assert.equal(plan(granted, 'picker'), 'open_picker')                     // having the permission does not change the default
  assert.equal(plan(undetermined, 'read_contacts'), 'request_permission')
  assert.equal(plan(granted, 'read_contacts'), 'sync')
  assert.equal(plan(denied, 'read_contacts'), 'open_picker')
})

test('web and restricted devices only get the manual way', () => {
  assert.equal(planContacts({ platform: 'web', permission: null, explainerAccepted: true }), 'manual_only')
  assert.equal(contactsAction({ platform: 'ios', status: 'restricted', explainerAccepted: true }), 'manual_only')
})

test('permission answers map to the core status', () => {
  assert.equal(permissionStatusOf(null), 'not_determined')
  assert.equal(permissionStatusOf(undetermined), 'not_determined')
  assert.equal(permissionStatusOf(denied), 'denied')
  assert.equal(permissionStatusOf(granted), 'authorized')
  assert.equal(permissionStatusOf(limited), 'limited')
})

/* ---------- what leaves the phone ---------- */
const book = [
  { id: '1', name: 'Aso Karim', firstName: 'Aso', emails: [{ email: 'aso@example.com' }], image: { uri: 'file://x.jpg' }, note: 'secret', birthday: { day: 1 }, phoneNumbers: [{ number: '0750 123 4567', label: 'mobile', id: 'p1' }] },
  { id: '2', name: 'No Number', emails: [{ email: 'x@y.z' }] },
  { id: '3', name: 'Zana', phoneNumbers: [{ number: '+964 770 123 4567' }, { number: '' }, { number: null }, {}] },
]

test('numbersOf keeps phone-number strings only: the result has no name, email, photo, note or label', () => {
  const out = numbersOf(book)
  assert.deepEqual(out, [{ numbers: ['0750 123 4567'] }, { numbers: ['+964 770 123 4567'] }])
  for (const c of out) assert.deepEqual(Object.keys(c), ['numbers'])
  const flat = JSON.stringify(out)
  for (const secret of ['Aso', 'Karim', 'Zana', 'example.com', 'file://', 'secret', 'mobile', 'p1']) assert.ok(!flat.includes(secret), `leaked ${secret}`)
})

test('E17: empty address book, 8,000 contacts, 6 numbers on one contact, repeats, foreign numbers, no country code', () => {
  assert.deepEqual(buildUpload([], 'IQ').numbers, [])
  assert.equal(buildUpload([], 'IQ').batches.length, 0)

  const many = Array.from({ length: 8000 }, (_, i) => ({ numbers: [`+9647${String(500000000 + i * 7).slice(0, 9)}`] }))
  const big = buildUpload(many, 'IQ')
  assert.equal(big.stats.considered, 5000)                                 // first 5,000 contacts
  assert.equal(big.stats.overCap, 3000)
  assert.ok(big.batches.every(b => b.length <= 500))                       // batches of at most 500

  const six = buildUpload([{ numbers: ['+9647501234561', '+9647501234562', '+9647501234563', '+9647501234564', '+9647501234565', '+9647501234566'] }], 'IQ')
  assert.equal(six.numbers.length, 3)                                      // first 3 numbers per contact

  const same = buildUpload([{ numbers: ['+9647501234567'] }, { numbers: ['0750 123 4567'] }], 'IQ')
  assert.deepEqual(same.numbers, ['+9647501234567'])                       // one upload per number

  const foreign = buildUpload([{ numbers: ['+905321234567', '07501234567'] }], 'IQ')
  assert.deepEqual(foreign.numbers, ['+905321234567', '+9647501234567'])   // foreign kept; the device region fills the missing code
})

test('wantsEdges: the one-way codes are kept only when sync is on AND (tell me, or mutual)', () => {
  const c = (syncEnabled, notifyJoined, discoverableBy) => ({ syncEnabled, notifyJoined, discoverableBy })
  assert.equal(wantsEdges(c(false, true, 'mutual')), false)
  assert.equal(wantsEdges(c(true, false, 'everyone')), false)
  assert.equal(wantsEdges(c(true, true, 'everyone')), true)
  assert.equal(wantsEdges(c(true, false, 'mutual')), true)
  assert.equal(wantsEdges(c(true, false, 'nobody')), false)
})

/* ---------- the upload ---------- */
const nums = (n, from = 0) => Array.from({ length: n }, (_, i) => `+96475${String(1000000 + from + i).padStart(7, '0')}`)
const answerFor = (batch, offset) => ({ ok: true, value: { matches: batch.length ? [{ uploadIndex: offset, userId: `u-${offset}`, card: { id: `u-${offset}` } }] : [], allowed: batch.length, why: 'ok' } })

test('uploadBatches: one POST per batch with exactly {numbers, offset, storeEdges}, offsets counting from the start', async () => {
  const bodies = []
  const progress = []
  const batches = [nums(500), nums(500, 500), nums(120, 1000)]
  const r = await uploadBatches(batches, async b => { bodies.push(b); return answerFor(b.numbers, b.offset) }, { storeEdges: true, onProgress: (d, t) => progress.push([d, t]) })
  assert.deepEqual(bodies.map(b => [b.numbers.length, b.offset, b.storeEdges]), [[500, 0, true], [500, 500, true], [120, 1000, true]])
  for (const b of bodies) assert.deepEqual(Object.keys(b).sort(), ['numbers', 'offset', 'storeEdges'])
  assert.deepEqual(progress.at(-1), [1120, 1120])
  assert.equal(r.checked, 1120)
  assert.equal(r.stopped, null)
  assert.deepEqual(r.matches.map(m => m.userId), ['u-0', 'u-500', 'u-1000'])
})

test('the request bodies hold phone numbers and counters only: no name field anywhere', async () => {
  const bodies = []
  const contacts = numbersOf(book)
  const prepared = buildUpload(contacts, 'IQ')
  await uploadBatches(prepared.batches, async b => { bodies.push(b); return answerFor(b.numbers, b.offset) }, { storeEdges: false })
  const wire = JSON.stringify(bodies)
  assert.ok(!/name|email|note|image|label|Aso|Zana/i.test(wire), wire)
  assert.ok(bodies.every(b => b.numbers.every(n => /^\+[1-9]\d{7,14}$/.test(n))))
})

test('a person found twice is shown once; a startOffset continues a longer upload (the Android picker adds one contact at a time)', async () => {
  const same = async b => ({ ok: true, value: { matches: [{ uploadIndex: b.offset, userId: 'same', card: {} }], allowed: b.numbers.length, why: 'ok' } })
  const r = await uploadBatches([nums(2), nums(2, 2)], same, { storeEdges: false })
  assert.equal(r.matches.length, 1)
  const seen = []
  await uploadBatches([nums(1)], async b => { seen.push(b.offset); return answerFor(b.numbers, b.offset) }, { storeEdges: false, startOffset: 3 })
  assert.deepEqual(seen, [3])
})

test('cancel stops before the next batch and keeps what was found', async () => {
  let calls = 0
  let stop = false
  const r = await uploadBatches([nums(10), nums(10, 10), nums(10, 20)], async b => { calls++; stop = true; return answerFor(b.numbers, b.offset) }, { storeEdges: false, isCancelled: () => stop })
  assert.equal(calls, 1)
  assert.equal(r.stopped, 'cancelled')
  assert.equal(r.matches.length, 1)
})

test('the budget running out (fewer looked up than sent) stops with the server reason and keeps the matches', async () => {
  const post = async b => ({ ok: true, value: { matches: [{ uploadIndex: b.offset, userId: 'x', card: {} }], allowed: 3, why: 'daily_cap' } })
  const r = await uploadBatches([nums(10), nums(10, 10)], post, { storeEdges: false })
  assert.equal(r.stopped, 'daily_cap')
  assert.equal(r.checked, 3)
  assert.equal(r.matches.length, 1)
})

test('refusals stop the upload: offline, budget (429), flagged (403), minor, anything else', async () => {
  const fail = failure => async () => ({ ok: false, failure })
  const run = f => uploadBatches([nums(5), nums(5, 5)], fail(f), { storeEdges: false }).then(r => r.stopped)
  assert.equal(await run({ kind: 'offline' }), 'offline')
  assert.equal(await run({ kind: 'api', status: 429, code: 'CONTACTS_BUDGET', details: null }), 'budget')
  assert.equal(await run({ kind: 'api', status: 429, code: '', details: null }), 'budget')
  assert.equal(await run({ kind: 'api', status: 403, code: 'CONTACTS_FLAGGED', details: null }), 'flagged')
  assert.equal(await run({ kind: 'api', status: 400, code: 'CONTACTS_MINOR', details: null }), 'minor')
  assert.equal(await run({ kind: 'api', status: 500, code: 'X', details: null }), 'error')
})

test('every way an upload can stop has a sentence', () => {
  for (const reason of STOP_REASONS) assert.ok(ONBOARDING_STRINGS[stopKey(reason)], `no sentence for ${reason}`)
  assert.equal(stopKey(null), null)
})
