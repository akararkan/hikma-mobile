import test from 'node:test'
import assert from 'node:assert/strict'
import { createFieldChecker, verdictOf, IDLE } from '../fieldCheck.ts'
import { ALLOW } from '../check.ts'

function rig(check) {
  const seen = []
  let pending = null
  const c = createFieldChecker({
    check, onChange: v => seen.push(v.state),
    setTimer: (fn) => { pending = fn; return 1 }, clearTimer: () => { pending = null },
  })
  return { c, seen, fire: () => { const f = pending; pending = null; f && f() }, get armed() { return pending !== null } }
}
const tick = () => new Promise(r => setImmediate(r))

test('nothing is asked until the 600 ms timer fires; empty text asks nothing', async () => {
  let calls = 0
  const r = rig(async () => { calls++; return { ...ALLOW } })
  r.c.update('display_name', '')
  assert.equal(r.armed, false)
  r.c.update('display_name', 'Amina')
  assert.equal(calls, 0)
  assert.equal(r.armed, true)
  r.fire(); await tick()
  assert.equal(calls, 1)
  assert.deepEqual(r.seen.slice(-2), ['checking', 'ok'])
})

test('typing again before the timer restarts it (one check for a burst)', async () => {
  let calls = 0
  const r = rig(async () => { calls++; return { ...ALLOW } })
  r.c.update('tag', 'a'); r.c.update('tag', 'ab'); r.c.update('tag', 'abc')
  r.fire(); await tick()
  assert.equal(calls, 1)
})

test('a real block says blocked with the name line key; a fail-open answer says nothing', async () => {
  assert.deepEqual(verdictOf({ ...ALLOW, action: 'block' }), { state: 'blocked', key: 'mod.blockName' })
  assert.deepEqual(verdictOf({ ...ALLOW, action: 'block', failedOpen: true }), { state: 'ok', key: null })
  assert.deepEqual(verdictOf({ ...ALLOW, action: 'nudge' }), { state: 'ok', key: null })
  const r = rig(async () => ({ ...ALLOW, action: 'block' }))
  r.c.update('username', 'someone'); r.fire(); await tick()
  assert.equal(r.seen.at(-1), 'blocked')
})

test('a check that throws never blocks; a stale answer is dropped', async () => {
  const r = rig(async () => { throw new Error('network') })
  r.c.update('tag', 'x'); r.fire(); await tick()
  assert.equal(r.seen.at(-1), 'ok')
  let release
  const slow = rig(() => new Promise(res => { release = () => res({ ...ALLOW, action: 'block' }) }))
  slow.c.update('tag', 'one'); slow.fire()
  slow.c.update('tag', 'two')          // supersedes
  release(); await tick()
  assert.notEqual(slow.seen.at(-1), 'blocked')
  assert.equal(IDLE.state, 'idle')
})

test('disabled field resets to idle and asks nothing', () => {
  const r = rig(async () => ({ ...ALLOW }))
  r.c.update('tag', 'abc', false)
  assert.equal(r.armed, false)
  assert.equal(r.seen.at(-1), 'idle')
})
