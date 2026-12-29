// Error classification. Run: node --test src/features/create/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyJobError, failMessageKey } from '../errors.ts'

const e = (o) => Object.assign(new Error('x'), o)

test('abort is not a failure', () => assert.equal(classifyJobError(e({ name: 'AbortError' })).kind, 'ABORT'))
test('no status = no connection', () => { const c = classifyJobError(e({})); assert.equal(c.kind, 'NETWORK'); assert.equal(c.hint, 'RETRY_NOW') })
test('video too large is final with a Trim hint (413 or by code)', () => {
  for (const x of [e({ status: 413 }), e({ status: 400, code: 'VIDEO_TOO_LARGE' }), e({ status: 400, code: 'SIZE_MISMATCH' })]) {
    const c = classifyJobError(x); assert.equal(c.kind, 'FINAL'); assert.equal(c.hint, 'TRIM')
  }
})
test('format problems are final with Choose another', () => {
  for (const x of [e({ status: 415 }), e({ status: 422, code: 'CORRUPT_FILE' }), e({ status: 400, code: 'INVALID_VIDEO' })]) {
    assert.equal(classifyJobError(x).kind, 'FINAL'); assert.equal(classifyJobError(x).hint, 'CHOOSE_ANOTHER')
  }
})
test('server trouble, throttling and the rolled-back multipart bodies are retryable', () => {
  for (const x of [e({ status: 503 }), e({ status: 500 }), e({ status: 429 }), e({ status: 408 }), e({ status: 502, payload: { error: 'upload_failed' } }), e({ status: 500, payload: { error: 'post_create_failed' } })]) {
    assert.equal(classifyJobError(x).kind, 'RETRYABLE')
  }
  assert.equal(classifyJobError(e({ status: 503, code: 'MEDIA_MODERATION_UNAVAILABLE' })).kind, 'RETRYABLE')
})
test('moderation refusals are REJECTED even when they arrive as a 400', () => {
  for (const code of ['MEDIA_NSFW_BLOCKED', 'MODERATION_NOT_APPROVED', 'CONTENT_BLOCKED']) assert.equal(classifyJobError(e({ status: 400, code })).kind, 'REJECTED')
})
test('other 4xx are final', () => assert.equal(classifyJobError(e({ status: 400, code: 'VALIDATION_FAILED' })).kind, 'FINAL'))
test('message keys', () => {
  assert.equal(failMessageKey('NETWORK_LOST'), 'job.err.network'); assert.equal(failMessageKey('VIDEO_TOO_LARGE'), 'job.err.tooLarge')
  assert.equal(failMessageKey('UNSUPPORTED_FORMAT'), 'job.err.format'); assert.equal(failMessageKey('SERVER_BUSY'), 'job.err.busy')
  assert.equal(failMessageKey('MODERATION_NOT_APPROVED'), 'job.err.rejected'); assert.equal(failMessageKey('???'), 'job.err.generic')
  assert.equal(failMessageKey(null), 'job.err.generic')
})

test('a text block (CONTENT_REJECTED) is REJECTED and never retried; appeal only when the server allows it', () => {
  const blocked = classifyJobError(e({ status: 400, code: 'CONTENT_REJECTED', payload: { appealable: true, decisionId: 'd1' } }))
  assert.deepEqual([blocked.kind, blocked.canAppeal], ['REJECTED', true])
  assert.equal(classifyJobError(e({ status: 400, code: 'CONTENT_REJECTED', payload: { appealable: false, decisionId: 'd1' } })).canAppeal, false)
  assert.equal(classifyJobError(e({ status: 400, code: 'CONTENT_REJECTED', payload: { appealable: true } })).canAppeal, false)
  assert.equal(classifyJobError(e({ status: 400, code: 'CONTENT_REJECTED' })).kind, 'REJECTED')
})
