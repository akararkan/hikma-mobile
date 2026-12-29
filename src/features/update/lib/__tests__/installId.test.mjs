import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { INSTALL_ID_RE, rolloutBucket } from '@nibras/update-core'
import { createInstallIdStore, INSTALL_ID_KEY, UPDATE_KEY_PREFIX } from '../installId.ts'
import { keysToWipe } from '../../../../shared/net/core/index.ts'
import { makeKv } from './helpers.mjs'

const random16 = () => new Uint8Array(randomBytes(16))

test('the install id is 22 base64url characters from 16 random bytes (hand-written encoder, no Buffer)', () => {
  const store = createInstallIdStore(makeKv(), random16)
  const id = store.get()
  assert.match(id, INSTALL_ID_RE)
  assert.equal(id.length, 22)
  const bytes = new Uint8Array([...Array(16).keys()])
  const fixed = createInstallIdStore(makeKv(), () => bytes).get()
  assert.equal(fixed, Buffer.from(bytes).toString('base64url'))        // Node's own encoder agrees
  const hi = new Uint8Array(16).fill(255)
  assert.equal(createInstallIdStore(makeKv(), () => hi).get(), Buffer.from(hi).toString('base64url'))
})

test('it is made once and stays the same, also after the app restarts', () => {
  const kv = makeKv()
  let n = 0
  const rnd = () => { n++; return random16() }
  const a = createInstallIdStore(kv, rnd).get()
  assert.equal(createInstallIdStore(kv, rnd).get(), a)                  // a new store over the same storage
  assert.equal(n, 1)
  assert.equal(kv.map.get(INSTALL_ID_KEY), a)
})

test('a stored value that is not a valid id is replaced; a broken random source gives no id (the rollout then counts only at 100%)', () => {
  const kv = makeKv(); kv.set(INSTALL_ID_KEY, 'not an id')
  const id = createInstallIdStore(kv, random16).get()
  assert.match(id, INSTALL_ID_RE)
  assert.equal(createInstallIdStore(makeKv(), () => new Uint8Array(3)).get(), null)
  assert.equal(createInstallIdStore(makeKv(), () => { throw new Error('no entropy') }).get(), null)
})

test('it is a SEPARATE value from the guest id', async () => {
  const { guestIdStore } = await import('../../../guest/lib/guestId.ts').then(m => ({ guestIdStore: m.createGuestIdStore }))
  const kv = makeKv()
  const rnd = () => new Uint8Array(randomBytes(16))
  assert.notEqual(createInstallIdStore(kv, rnd).get(), guestIdStore(kv, rnd).get())
})

test('the rollout it feeds is stable per version and reshuffles for a new one', () => {
  const id = createInstallIdStore(makeKv(), random16).get()
  assert.equal(rolloutBucket(id, '2.0.0'), rolloutBucket(id, '2.0.0'))
  const buckets = new Set(['2.0.0', '2.0.1', '2.1.0', '3.0.0', '3.1.0', '4.0.0'].map(v => rolloutBucket(id, v)))
  assert.ok(buckets.size > 1)
})

test('sign-up and sign-out do not wipe it: the update prefix is on the device keep-list (claimDeviceFor)', () => {
  const src = readFileSync(new URL('../../../../shared/session/signOutCleanup.ts', import.meta.url), 'utf8')
  const block = /DEVICE_KEEP: KeepRules = \{[\s\S]*?prefixes: \[([\s\S]*?)\n  \],/.exec(src)[1]
  const prefixes = [...block.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/'([^']+)'/g)].map(m => m[1])
  assert.ok(prefixes.includes(UPDATE_KEY_PREFIX), 'nibras.update. must be kept')
  const exact = [...(/exact: \[([\s\S]*?)\],\n  prefixes/.exec(src)[1]).replace(/\/\/.*$/gm, '').matchAll(/'([^']+)'/g)].map(m => m[1])
  const keys = [INSTALL_ID_KEY, 'nibras.update.state.v1', 'nibras.update.policy.android.v1', 'nibras.update.iosLookup.v1', 'ika_token', 'nibras_text_draft']
  const wiped = keysToWipe(keys, { exact, prefixes })
  assert.deepEqual([...wiped].sort(), ['ika_token', 'nibras_text_draft'])
})
