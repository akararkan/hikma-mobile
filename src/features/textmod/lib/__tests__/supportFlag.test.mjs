import test from 'node:test'
import assert from 'node:assert/strict'
import { readSupportConfig, createSupportFlag, SUPPORT_RETRY_MS } from '../supportFlag.ts'

test('the care card is OFF unless the config says supportCardEnabled === true', () => {
  for (const cfg of [null, undefined, {}, { supportCardEnabled: false }, { supportCardEnabled: 'true' }, { supportCardEnabled: 1 }, 'x']) assert.equal(readSupportConfig(cfg).enabled, false)
  assert.equal(readSupportConfig({ supportCardEnabled: true }).enabled, true)
})

test('the support URL must be https; anything else is dropped (the card then has no support button)', () => {
  assert.equal(readSupportConfig({ supportCardEnabled: true, supportUrl: 'https://example.org/help' }).url, 'https://example.org/help')
  for (const u of ['http://example.org', 'javascript:alert(1)', 'tel:123', '', '  ', 5]) assert.equal(readSupportConfig({ supportCardEnabled: true, supportUrl: u }).url, null)
})

test('a failed ask is OFF, is retried after a minute, and the answer is cached once good', async () => {
  let now = 0, calls = 0, fail = true
  const flag = createSupportFlag({ now: () => now, fetchConfig: async () => { calls++; if (fail) throw new Error('down'); return { supportCardEnabled: true } } })
  assert.equal((await flag.get()).enabled, false); assert.equal(calls, 1)
  assert.equal((await flag.get()).enabled, false); assert.equal(calls, 1)        // too soon
  now += SUPPORT_RETRY_MS + 1; fail = false
  assert.equal((await flag.get()).enabled, true); assert.equal(calls, 2)
  assert.equal((await flag.get()).enabled, true); assert.equal(calls, 2)        // cached
})
