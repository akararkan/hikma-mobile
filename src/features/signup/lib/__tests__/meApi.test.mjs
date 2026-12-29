/* The signed-in client for steps 7 to 11 against a fake transport (no network, no React). Run: npm run test:signup */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createMeApi } from '../../api/meApi.ts'

function fake(answer) {
  const calls = []
  return { calls, call: async (method, path, body) => { calls.push({ method, path, body }); return answer(method, path, body) } }
}
const apiError = (status, code, details) => Object.assign(new Error(code), { status, code, details })

test('topics: GET /interests/topics, ids in the server order, junk dropped', async () => {
  const t = fake(() => [{ id: 'music', sortOrder: 1 }, { sortOrder: 2 }, { id: 'travel', sortOrder: 3 }])
  const r = await createMeApi(t).topics()
  assert.deepEqual(t.calls[0], { method: 'GET', path: '/api/v1/interests/topics', body: undefined })
  assert.deepEqual(r, { ok: true, value: [{ id: 'music', sortOrder: 1 }, { id: 'travel', sortOrder: 3 }] })
})

test('interests: read as {more, less}; save sends exactly {more, less}', async () => {
  const t = fake((m) => (m === 'GET' ? { more: ['music'], less: ['cars'] } : { saved: 4, removed: 0 }))
  const api = createMeApi(t)
  assert.deepEqual(await api.getInterests(), { ok: true, value: { more: ['music'], less: ['cars'] } })
  assert.deepEqual((await api.saveInterests({ more: ['a', 'b', 'c'], less: [] })).ok, true)
  assert.deepEqual(t.calls[1], { method: 'PUT', path: '/api/v1/me/interests', body: { more: ['a', 'b', 'c'], less: [] } })
  // clearing (Settings) is two empty lists
  await api.saveInterests({ more: [], less: [] })
  assert.deepEqual(t.calls[2].body, { more: [], less: [] })
})

test('interests: INTERESTS_INVALID comes back as a failure with its sub-code', async () => {
  const t = fake(() => { throw apiError(400, 'INTERESTS_INVALID', { code: 'too_few' }) })
  const r = await createMeApi(t).saveInterests({ more: ['a'], less: [] })
  assert.deepEqual(r, { ok: false, failure: { kind: 'api', status: 400, code: 'INTERESTS_INVALID', details: { code: 'too_few' } } })
})

test('onboarding: the next step, null, and the save call', async () => {
  const api = (answer) => createMeApi(fake(() => answer))
  assert.deepEqual(await api({ step: 'contacts' }).getOnboarding(), { ok: true, value: { step: 'contacts' } })
  assert.deepEqual(await api({ step: null }).getOnboarding(), { ok: true, value: { step: null } })
  const t = fake(() => ({ ok: true }))
  assert.equal((await createMeApi(t).setOnboarding('done')).ok, true)
  assert.deepEqual(t.calls[0], { method: 'PUT', path: '/api/v1/me/onboarding', body: { step: 'done' } })
})

test('contacts status and consent: shapes in and out', async () => {
  const t = fake((m) => (m === 'GET' ? { syncEnabled: false, notifyJoined: false, discoverableBy: 'everyone', syncedAt: null, ageGroup: 'adult', canSync: true, hasPhone: true } : { ok: true }))
  const api = createMeApi(t)
  assert.deepEqual(await api.contactsStatus(), { ok: true, value: { syncEnabled: false, notifyJoined: false, discoverableBy: 'everyone', syncedAt: null, ageGroup: 'adult', canSync: true } })
  await api.saveConsent({ syncEnabled: true, notifyJoined: true, discoverableBy: 'mutual', extra: 'x' })
  assert.deepEqual(t.calls[1], { method: 'PUT', path: '/api/v1/me/contacts/consent', body: { syncEnabled: true, notifyJoined: true, discoverableBy: 'mutual' } })
})

test('contacts status: an unknown discoverability is read as the safest value; canSync false is kept', async () => {
  const r = await createMeApi(fake(() => ({ syncEnabled: true, notifyJoined: false, discoverableBy: 'whoever', canSync: false, ageGroup: 'minor' }))).contactsStatus()
  assert.equal(r.ok && r.value.discoverableBy, 'nobody')
  assert.equal(r.ok && r.value.canSync, false)
})

test('match: the body holds numbers, offset and storeEdges and NOTHING else; answers carry cards, never a number', async () => {
  const t = fake(() => ({ matches: [{ uploadIndex: 501, userId: 'u-1', card: { id: 'u-1', username: 'aso' } }, { bad: true }], allowed: 2, why: 'ok' }))
  const r = await createMeApi(t).match({ numbers: ['+9647501234567', '+9647701234567'], offset: 500, storeEdges: true, name: 'Aso', phone: 'x' })
  assert.deepEqual(t.calls[0], { method: 'POST', path: '/api/v1/me/contacts/match', body: { numbers: ['+9647501234567', '+9647701234567'], offset: 500, storeEdges: true } })
  assert.deepEqual(Object.keys(t.calls[0].body).sort(), ['numbers', 'offset', 'storeEdges'])
  assert.deepEqual(r, { ok: true, value: { matches: [{ uploadIndex: 501, userId: 'u-1', card: { id: 'u-1', username: 'aso' } }], allowed: 2, why: 'ok' } })
})

test('disconnect: DELETE /me/contacts answers how many numbers were removed', async () => {
  const t = fake(() => ({ edgesDeleted: 42 }))
  assert.deepEqual(await createMeApi(t).disconnect(), { ok: true, value: { removed: 42 } })
  assert.deepEqual(t.calls[0], { method: 'DELETE', path: '/api/v1/me/contacts', body: undefined })
})

test('starter follows: entries with a card, source kept, unknown source treated as popular', async () => {
  const r = await createMeApi(fake(() => [
    { userId: 'a', source: 'contact', card: { id: 'a' } },
    { userId: 'b', source: 'interest', topic: 'music', card: { id: 'b' } },
    { userId: 'c', source: 'weird', card: { id: 'c' } },
    { nope: 1 },
  ])).starterFollows()
  assert.deepEqual(r.ok && r.value.map(e => [e.userId, e.source, e.topic]), [['a', 'contact', null], ['b', 'interest', 'music'], ['c', 'popular', null]])
})

test('no answer and a server error are told apart; a body of the wrong shape is a plain server problem', async () => {
  const off = await createMeApi(fake(() => { throw new TypeError('network') })).contactsStatus()
  assert.deepEqual(off, { ok: false, failure: { kind: 'offline' } })
  const bad = await createMeApi(fake(() => 'oops')).getInterests()
  assert.equal(bad.ok, false)
  assert.equal(bad.failure.status, 502)
})
