import test from 'node:test'
import assert from 'node:assert/strict'
import { UPDATE_START } from '@nibras/update-core'
import { createStateStore, parseState, STATE_KEY } from '../stateStore.ts'
import { makeKv } from './helpers.mjs'

test('state round-trips through storage', () => {
  const s = createStateStore(makeKv())
  assert.deepEqual(s.load(), UPDATE_START)
  const v = { snoozedVersion: '2.0.0', snoozeUntil: 5, snoozeCount: 2, skippedVersion: '1.9.0', lastSoftAt: 7 }
  s.save(v)
  assert.deepEqual(s.load(), v)
})

test('damaged or hostile state is the clean start', () => {
  for (const bad of ['{', 'null', '[]', '"x"', '{"snoozeCount":-1,"snoozeUntil":"x","lastSoftAt":"y"}']) {
    const kv = makeKv(); kv.set(STATE_KEY, bad)
    const s = createStateStore(kv).load()
    assert.equal(s.snoozeCount, 0); assert.equal(s.snoozeUntil, 0); assert.equal(s.lastSoftAt, null)
  }
  assert.equal(parseState({ snoozedVersion: 'x'.repeat(100) }).snoozedVersion, null)
  assert.equal(parseState({ snoozeCount: 1.5 }).snoozeCount, 0)
})

test('a storage that throws never reaches the caller', () => {
  const boom = { get() { throw new Error('x') }, set() { throw new Error('x') }, remove() { throw new Error('x') } }
  const s = createStateStore(boom)
  assert.deepEqual(s.load(), UPDATE_START)
  s.save(UPDATE_START)
})
