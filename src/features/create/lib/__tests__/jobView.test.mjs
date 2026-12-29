// jobView + formatBytes. Run: node --test src/features/create/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import { jobView, formatBytes } from '../jobView.ts'

const job = (state, extra = {}) => ({
  id: 'j', accountId: 'A', kind: 'POST', state, idempotencyKey: 'k', createdAt: 1, updatedAt: 1, label: 'Post', payload: {}, maxPct: 0, attempts: 0,
  items: [{ id: 'i', position: 0, mediaKind: 'IMAGE', uri: 'file:///a', bytesTotal: 1000, bytesConfirmed: 500, state: 'UPLOADING' }], ...extra,
})

test('uploading shows a determinate bar and may be paused', () => {
  const v = jobView(job('UPLOADING'))
  assert.equal(v.labelKey, 'job.uploading'); assert.equal(v.determinate, true); assert.equal(v.indeterminate, false)
  assert.deepEqual(v.actions, ['pause', 'cancel']); assert.equal(v.keepOpen, true); assert.equal(v.tone, 'accent')
})

test('processing and review are indeterminate, calm, and not blamed', () => {
  for (const s of ['PROCESSING', 'MODERATION_PENDING']) {
    const v = jobView(job(s)); assert.equal(v.indeterminate, true); assert.equal(v.determinate, false); assert.equal(v.failKey, null)
  }
  assert.equal(jobView(job('MODERATION_PENDING')).labelKey, 'job.review')
})

test('pause reasons get their own label; a user pause does not ask to keep the app open', () => {
  assert.equal(jobView(job('PAUSED', { pausedReason: 'NETWORK', resumeState: 'UPLOADING' })).labelKey, 'job.waitingNetwork')
  assert.equal(jobView(job('PAUSED', { pausedReason: 'WIFI_ONLY', resumeState: 'UPLOADING' })).labelKey, 'job.waitingWifi')
  assert.equal(jobView(job('PAUSED', { pausedReason: 'RESTART', resumeState: 'UPLOADING' })).labelKey, 'job.restarted')
  const user = jobView(job('PAUSED', { pausedReason: 'USER', resumeState: 'UPLOADING' }))
  assert.equal(user.labelKey, 'job.paused'); assert.equal(user.keepOpen, false); assert.equal(user.frozen, true)
})

test('failures are red, carry a message key and the right actions', () => {
  const r = jobView(job('FAILED_RETRYABLE', { failCode: 'NETWORK_LOST' }))
  assert.equal(r.tone, 'danger'); assert.equal(r.failKey, 'job.err.network'); assert.deepEqual(r.actions, ['retry', 'cancel'])
  const f = jobView(job('FAILED_FINAL', { failCode: 'VIDEO_TOO_LARGE' }))
  assert.equal(f.failKey, 'job.err.tooLarge'); assert.deepEqual(f.actions, ['fix', 'delete'])
  const x = jobView(job('REJECTED', { rejectionCode: 'MODERATION_NOT_APPROVED', canAppeal: true }))
  assert.equal(x.failKey, 'job.err.rejected'); assert.deepEqual(x.actions, ['seeReason', 'appeal'])
})

test('published is green and offers View', () => {
  const v = jobView(job('PUBLISHED', { maxPct: 100 })); assert.equal(v.tone, 'success'); assert.equal(v.pct, 100); assert.deepEqual(v.actions, ['view'])
})

test('bytes format', () => {
  assert.equal(formatBytes(0), '0 B'); assert.equal(formatBytes(512), '512 B'); assert.equal(formatBytes(1536), '1.5 KB')
  assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB'); assert.equal(formatBytes(30 * 1024 * 1024), '30 MB'); assert.equal(formatBytes(Number.NaN), '0 B')
})
