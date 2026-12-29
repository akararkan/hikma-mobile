import test from 'node:test'
import assert from 'node:assert/strict'
import { makeBuster, wrap, unwrap, QUERY_CACHE_SCHEMA } from '../persistEnvelope.ts'

test('buster carries app version, build and cache schema', () => {
  assert.equal(makeBuster('1.4.2', '37'), `1.4.2:37:s${QUERY_CACHE_SCHEMA}`)
  assert.equal(makeBuster('', ''), `0:0:s${QUERY_CACHE_SCHEMA}`)
})

test('same buster round-trips the state', () => {
  const b = makeBuster('1.0.0', '1')
  const state = { queries: [{ queryKey: ['topics'] }], mutations: [] }
  assert.deepEqual(unwrap(wrap(state, b), b), state)
})

test('a different app version, build or schema drops the cache', () => {
  const state = { queries: [] }
  const env = wrap(state, makeBuster('1.0.0', '1'))
  assert.equal(unwrap(env, makeBuster('1.0.1', '1')), null)
  assert.equal(unwrap(env, makeBuster('1.0.0', '2')), null)
})

test('a blob written before the guard existed (no envelope) is dropped, not hydrated', () => {
  const legacy = { queries: [{ queryKey: ['settings'] }], mutations: [] }
  assert.equal(unwrap(legacy, makeBuster('1.0.0', '1')), null)
})

test('garbage never throws', () => {
  const b = makeBuster('1', '1')
  for (const bad of [null, undefined, 0, 'x', [], { b }, { s: {} }, { b: 1, s: {} }]) assert.equal(unwrap(bad, b), null)
})
