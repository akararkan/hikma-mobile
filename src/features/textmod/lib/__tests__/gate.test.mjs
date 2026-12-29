import test from 'node:test'
import assert from 'node:assert/strict'
import { gateText, answerNudge, shouldShowSupportCard } from '../gate.ts'
import { createNudgedSet, textHash, hashOf } from '../nudged.ts'
import { ALLOW } from '../check.ts'

const nudgeOutcome = { ...ALLOW, action: 'nudge', decisionId: 'd1' }
const fakeCheck = (outcome) => { const calls = []; const f = async (i) => { calls.push(i); return outcome }; f.calls = calls; return f }

test('allow, limit, hold and block go straight to the write; only a nudge stops', async () => {
  for (const action of ['allow', 'limit', 'hold', 'block']) {
    const g = await gateText({ surface: 'comment', text: 'some text' }, { check: fakeCheck({ ...ALLOW, action }), nudged: createNudgedSet() })
    assert.equal(g.go, true, action)
  }
  const g = await gateText({ surface: 'comment', text: 'some text' }, { check: fakeCheck(nudgeOutcome), nudged: createNudgedSet() })
  assert.equal(g.go, false)
})

test('NUDGE ONCE PER SESSION: after "Post anyway" the same text is not checked or nudged again', async () => {
  const nudged = createNudgedSet()
  const check = fakeCheck(nudgeOutcome)
  const first = await gateText({ surface: 'comment', text: 'same words' }, { check, nudged })
  assert.equal(first.go, false)
  assert.equal(answerNudge('post', 'same words', nudged), 'send')
  const again = await gateText({ surface: 'comment', text: '  same words  ' }, { check, nudged })      // trimmed: the same text
  assert.deepEqual([again.go, again.skipped], [true, true])
  assert.equal(check.calls.length, 1)
  const other = await gateText({ surface: 'comment', text: 'other words' }, { check, nudged })
  assert.equal(other.go, false)
})

test('"Edit" remembers nothing: the same text is nudged again', async () => {
  const nudged = createNudgedSet()
  assert.equal(answerNudge('edit', 'same words', nudged), 'edit')
  assert.equal(nudged.size, 0)
  assert.equal((await gateText({ surface: 'comment', text: 'same words' }, { check: fakeCheck(nudgeOutcome), nudged })).go, false)
})

test('only a hash is kept: 14 hex digits, never the text; clear() forgets (sign-out)', () => {
  const nudged = createNudgedSet()
  nudged.add('some private words')
  assert.equal(nudged.size, 1)
  assert.match(textHash('some private words'), /^[0-9a-f]{14}$/)
  assert.notEqual(textHash('a'), textHash('b'))
  assert.equal(hashOf('   '), null); nudged.add('   '); assert.equal(nudged.size, 1)
  nudged.clear(); assert.equal(nudged.has('some private words'), false)
})

test('the set is bounded', () => {
  const s = createNudgedSet(3)
  for (const t of ['aa', 'bb', 'cc', 'dd']) s.add(t)
  assert.equal(s.size, 3); assert.equal(s.has('aa'), false); assert.equal(s.has('dd'), true)
})

test('the care card needs the server flag AND the app switch (ships off)', () => {
  assert.equal(shouldShowSupportCard({ ...ALLOW, supportCard: true }, false), false)
  assert.equal(shouldShowSupportCard({ ...ALLOW, supportCard: false }, true), false)
  assert.equal(shouldShowSupportCard({ ...ALLOW, supportCard: true }, true), true)
})
