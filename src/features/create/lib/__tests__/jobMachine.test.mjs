// PublishJob state machine. Run: node --test src/features/create/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ALLOWED, JOB_STATES, TERMINAL, canTransition, applyTransition, resumeTarget, actionsFor, progressType, LABEL_KEY,
} from '../jobMachine.ts'

const job = (state, extra = {}) => ({ state, resumeState: null, updatedAt: 1, ...extra })

test('every state has an entry and a label key', () => {
  for (const s of JOB_STATES) {
    assert.ok(Array.isArray(ALLOWED[s]), s)
    assert.match(LABEL_KEY[s], /^job\./)
  }
})

test('every allowed transition is accepted and every other pair is refused (exhaustive)', () => {
  for (const from of JOB_STATES) {
    for (const to of JOB_STATES) {
      const r = applyTransition(job(from), to, 5)
      if (from === to) { assert.equal(r.ok, true, `${from}→${to} is an idempotent no-op`); continue }
      const allowed = ALLOWED[from].includes(to)
      assert.equal(r.ok, allowed, `${from}→${to}`)
      assert.equal(canTransition(from, to), allowed)
      if (!allowed) { assert.equal(r.job.state, from); assert.match(r.reason, /illegal/) }
    }
  }
})

test('terminal states have no exits', () => {
  for (const s of TERMINAL) assert.deepEqual(ALLOWED[s], [])
  assert.equal(applyTransition(job('PUBLISHED'), 'UPLOADING', 2).ok, false)
  assert.equal(applyTransition(job('CANCELLED'), 'PREPARING', 2).ok, false)
})

test('the happy path walks DRAFT → PUBLISHED, and image jobs may skip COMPRESSING', () => {
  let j = job('DRAFT')
  for (const to of ['PREPARING', 'UPLOADING', 'PROCESSING', 'MODERATION_PENDING', 'PUBLISHED']) {
    const r = applyTransition(j, to, 9); assert.equal(r.ok, true, to); j = r.job
  }
  assert.equal(j.state, 'PUBLISHED')
  assert.equal(applyTransition(job('PREPARING'), 'COMPRESSING', 3).ok, true)
})

test('pause remembers the working phase and resume re-enters it', () => {
  const paused = applyTransition(job('UPLOADING'), 'PAUSED', 10).job
  assert.equal(paused.resumeState, 'UPLOADING')
  assert.equal(resumeTarget(paused), 'UPLOADING')
  const resumed = applyTransition(paused, 'UPLOADING', 11)
  assert.equal(resumed.ok, true)
  assert.equal(resumed.job.resumeState, null)
  // a paused job with no memory falls back to PREPARING
  assert.equal(resumeTarget(job('PAUSED')), 'PREPARING')
})

test('rejection is held, fixable and dismissable; nothing goes public from failure', () => {
  assert.equal(canTransition('REJECTED', 'PUBLISHED'), false)
  assert.equal(canTransition('FAILED_FINAL', 'PUBLISHED'), false)
  assert.equal(canTransition('FAILED_RETRYABLE', 'PUBLISHED'), false)
  assert.equal(canTransition('REJECTED', 'DRAFT'), true)
  assert.equal(canTransition('FAILED_FINAL', 'DRAFT'), true)
  assert.equal(canTransition('MODERATION_PENDING', 'PUBLISHED'), true)
  assert.equal(canTransition('MODERATION_PENDING', 'REJECTED'), true)
})

test('patch is applied with the transition, and updatedAt moves', () => {
  const r = applyTransition(job('UPLOADING'), 'FAILED_RETRYABLE', 77, { failCode: 'NETWORK', attempts: 2 })
  assert.equal(r.job.failCode, 'NETWORK'); assert.equal(r.job.attempts, 2); assert.equal(r.job.updatedAt, 77)
})

test('user actions per state follow the §5.3 table', () => {
  assert.deepEqual(actionsFor('DRAFT'), ['continue', 'delete'])
  assert.deepEqual(actionsFor('UPLOADING'), ['pause', 'cancel'])
  assert.deepEqual(actionsFor('PROCESSING'), [])
  assert.deepEqual(actionsFor('PAUSED'), ['resume', 'cancel'])
  assert.deepEqual(actionsFor('FAILED_RETRYABLE'), ['retry', 'cancel'])
  assert.deepEqual(actionsFor('FAILED_FINAL'), ['fix', 'delete'])
  assert.deepEqual(actionsFor('REJECTED'), ['seeReason'])
  assert.deepEqual(actionsFor('REJECTED', { canAppeal: true }), ['seeReason', 'appeal'])
  assert.deepEqual(actionsFor('PUBLISHED'), ['view'])
})

test('progress type: percent only for video compression and upload', () => {
  assert.equal(progressType('COMPRESSING', true), 'determinate')
  assert.equal(progressType('COMPRESSING', false), 'indeterminate')
  assert.equal(progressType('UPLOADING', false), 'determinate')
  for (const s of ['PREPARING', 'PROCESSING', 'MODERATION_PENDING']) assert.equal(progressType(s, true), 'indeterminate')
  assert.equal(progressType('PAUSED', false), 'frozen')
  assert.equal(progressType('PUBLISHED', false), 'complete')
})
