import test from 'node:test'
import assert from 'node:assert/strict'
import { runGuard } from '../guardRun.ts'
import { createNudgedSet } from '../nudged.ts'
import { ALLOW } from '../check.ts'

const NUDGE = { ...ALLOW, action: 'nudge' }
const inp = (text) => ({ surface: 'comment', text })

function rig({ outcomeFor = () => ALLOW, choice = 'post', current } = {}) {
  const log = []
  const checked = []
  const deps = {
    check: async (i) => { checked.push(i.text); return outcomeFor(i.text) },
    nudged: createNudgedSet(),
    ask: async () => { log.push('ask'); return typeof choice === 'function' ? choice() : choice },
    unlock: () => log.push('unlock'),
    proceed: async () => { log.push('proceed'); return true },
    onEdit: () => log.push('edit'),
    current,
  }
  return { deps, log, checked }
}

test('allow: checks once, unlocks right before the write, then runs it', async () => {
  const r = rig()
  const out = await runGuard(inp('hello'), r.deps)
  assert.equal(out.ended, 'ran')
  assert.deepEqual(r.log, ['unlock', 'proceed'])
  assert.deepEqual(r.checked, ['hello'])
})

test('nudge then Edit: nothing is written and the composer is handed back', async () => {
  const r = rig({ outcomeFor: () => NUDGE, choice: 'edit' })
  const out = await runGuard(inp('rude words'), r.deps)
  assert.equal(out.ended, 'edited')
  assert.deepEqual(r.log, ['ask', 'edit'])
})

test('nudge then Post anyway posts the text that was checked, and remembers it (not nudged twice)', async () => {
  const r = rig({ outcomeFor: () => NUDGE })
  await runGuard(inp('draft one'), r.deps)
  assert.deepEqual(r.log, ['ask', 'unlock', 'proceed'])
  const again = rig({ outcomeFor: () => NUDGE })
  again.deps.nudged = r.deps.nudged
  await runGuard(inp('draft one'), again.deps)
  assert.deepEqual(again.log, ['unlock', 'proceed'])
  assert.deepEqual(again.checked, [])
})

test('text edited while the nudge was open: Post anyway re-checks the NEW text before anything is written', async () => {
  let now = 'first'
  const r = rig({
    outcomeFor: (t) => (t === 'first' ? NUDGE : ALLOW),
    choice: () => { now = 'second'; return 'post' },     // the person typed during the nudge, then tapped Post anyway
    current: () => inp(now),
  })
  const out = await runGuard(inp('first'), r.deps)
  assert.equal(out.ended, 'ran')
  assert.deepEqual(r.checked, ['first', 'second'])
  assert.deepEqual(r.log, ['ask', 'unlock', 'proceed'])
})

test('an edit that is nudged again asks again; the loop is bounded', async () => {
  let n = 0
  const r = rig({ outcomeFor: () => NUDGE, choice: 'post', current: () => inp('t' + n++) })
  const out = await runGuard(inp('t'), r.deps)
  assert.equal(out.ended, 'ran')
  assert.ok(r.checked.length <= 6)
})

test('several inputs: the first nudge stops there, Post anyway moves on to the next', async () => {
  const r = rig({ outcomeFor: (t) => (t === 'bio text' ? NUDGE : ALLOW) })
  await runGuard([{ surface: 'display_name', text: 'Name' }, { surface: 'bio', text: 'bio text' }], r.deps)
  assert.deepEqual(r.checked, ['Name', 'bio text'])
  assert.deepEqual(r.log, ['ask', 'unlock', 'proceed'])
})

test('a failing check never stops the write; a failing write reports ok:false (no care card)', async () => {
  const r = rig()
  r.deps.check = async () => { throw new Error('boom') }
  assert.equal((await runGuard(inp('x'), r.deps)).ended, 'ran')
  const w = rig()
  w.deps.proceed = async () => { throw new Error('write failed') }
  const out = await runGuard(inp('x'), w.deps)
  assert.equal(out.ok, false)
})

test('the screen going away during the nudge ends quietly without writing', async () => {
  const r = rig({ outcomeFor: () => NUDGE })
  r.deps.alive = () => false
  const out = await runGuard(inp('x'), r.deps)
  assert.equal(out.ended, 'gone')
  assert.deepEqual(r.log, [])
})
