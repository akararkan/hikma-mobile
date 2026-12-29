import test from 'node:test'
import assert from 'node:assert/strict'
import { createBusyRegistry, BUSY_REASONS, BUSY_TTL_MS, noteLinkOpened, busy, isBusy } from '../busyPort.ts'
import { registerDraftFlusher, flushDrafts } from '../draftPort.ts'

test('the registry: push gives a release function, each reason is listed once, idle is not busy', () => {
  const r = createBusyRegistry()
  assert.equal(r.isBusy(), false)
  const a = r.push('upload'), b = r.push('upload'), c = r.push('camera')
  assert.deepEqual(r.reasons(), ['camera', 'upload'].sort((x, y) => BUSY_REASONS.indexOf(x) - BUSY_REASONS.indexOf(y)))
  a(); assert.equal(r.isBusy(), true)
  a()                                                        // releasing twice is harmless
  assert.deepEqual(r.reasons(), ['camera', 'upload'].sort((x, y) => BUSY_REASONS.indexOf(x) - BUSY_REASONS.indexOf(y)))
  b(); c()
  assert.equal(r.isBusy(), false)
})

test('every reason of BRIEF 4.8 exists, and an unknown one never hides a prompt', () => {
  for (const reason of ['auth', 'guest_signup', 'recording', 'camera', 'upload', 'typing', 'checkout', 'call', 'link']) assert.ok(BUSY_REASONS.includes(reason), reason)
  const r = createBusyRegistry()
  r.push('reels'); r.push('feed'); r.push(undefined)
  assert.equal(r.isBusy(), false)                            // reels and the feed are NOT busy
})

test('listeners hear start and end; a throwing listener does not stop the others', () => {
  const r = createBusyRegistry()
  let n = 0
  r.subscribe(() => { throw new Error('bad') })
  const off = r.subscribe(() => { n++ })
  const end = r.push('typing'); end()
  assert.equal(n, 2)
  off(); r.push('typing')
  assert.equal(n, 2)
})

test('a token nobody released expires, so a crashed screen cannot keep the app busy for ever', () => {
  let t = 1_000_000
  const r = createBusyRegistry(() => t)
  r.push('upload')
  t += BUSY_TTL_MS
  assert.equal(r.isBusy(), true)
  t += 1
  assert.equal(r.isBusy(), false)
  t = 0; r.push('upload'); t = -10 * BUSY_TTL_MS            // a clock set far back does not keep it either
  assert.equal(r.isBusy(), false)
})

test('a link or notification opening the app is busy for a short while (the content must be visible first)', async () => {
  assert.equal(isBusy(), false)
  noteLinkOpened(20)
  assert.deepEqual(busy.reasons(), ['link'])
  await new Promise(res => setTimeout(res, 60))
  assert.equal(isBusy(), false)
})

test('draft flushers: a forced update saves every composer; one that throws does not stop the rest', () => {
  const calls = []
  const off1 = registerDraftFlusher(() => calls.push('chat'))
  registerDraftFlusher(() => { throw new Error('x') })
  const off3 = registerDraftFlusher(() => calls.push('post'))
  assert.equal(flushDrafts(), 2)
  assert.deepEqual(calls, ['chat', 'post'])
  off1(); off3()
})
