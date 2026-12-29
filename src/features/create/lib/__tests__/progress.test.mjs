// Progress math, ETA smoothing, announcements, backoff. Run: node --test src/features/create/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PROGRESS_WEIGHTS, overallProgress, monotonic, newEta, updateEta, formatEta, shouldAnnounce, backoffMs, shouldGiveUp, RETRY,
  ETA_WARMUP_MS,
} from '../progress.ts'

const img = (total, confirmed = 0, extra = {}) => ({ mediaKind: 'IMAGE', bytesTotal: total, bytesConfirmed: confirmed, ...extra })
const vid = (total, confirmed = 0, extra = {}) => ({ mediaKind: 'VIDEO', bytesTotal: total, bytesConfirmed: confirmed, ...extra })

test('weights sum to 100 for images and video', () => {
  for (const w of Object.values(PROGRESS_WEIGHTS)) assert.equal(w.PREPARING + w.COMPRESSING + w.UPLOADING + w.PROCESSING, 100)
})

test('upload percent = confirmed / total, inside the upload band', () => {
  const half = overallProgress({ state: 'UPLOADING', items: [img(1000, 500)] })
  assert.equal(half.determinate, true)
  assert.equal(half.phase, 'UPLOADING')
  assert.equal(half.pct, Math.round(5 + 15 + 65 * 0.5))       // 52.5 → 53 (rounded)
  assert.equal(overallProgress({ state: 'UPLOADING', items: [img(1000, 0)] }).pct, 20)
  assert.equal(overallProgress({ state: 'UPLOADING', items: [img(1000, 1000)] }).pct, 85)
})

test('multi-item progress is size-weighted', () => {
  // a 9 MB file at 100% and a 1 MB file at 0% → 90 % of the upload band, not 50 %
  const r = overallProgress({ state: 'UPLOADING', items: [img(9_000_000, 9_000_000), img(1_000_000, 0)] })
  assert.equal(r.pct, Math.round(5 + 15 + 65 * 0.9))
})

test('video compression is determinate; image compression is not', () => {
  const v = overallProgress({ state: 'COMPRESSING', items: [vid(10_000_000, 0, { compressFraction: 0.5 })] })
  assert.equal(v.determinate, true)
  assert.equal(v.pct, Math.round(3 + 30 * 0.5))
  const i = overallProgress({ state: 'COMPRESSING', items: [img(1000, 0)] })
  assert.equal(i.determinate, false)
})

test('indeterminate phases never claim a measurement', () => {
  for (const state of ['PREPARING', 'PROCESSING', 'MODERATION_PENDING']) {
    assert.equal(overallProgress({ state, items: [img(10, 10)] }).determinate, false, state)
  }
  assert.equal(overallProgress({ state: 'PROCESSING', items: [img(10, 10)] }).pct, 85)
  assert.equal(overallProgress({ state: 'PUBLISHED', items: [img(10, 10)] }).pct, 100)
})

test('progress is monotonic: a restarted phase never shrinks the bar', () => {
  const before = overallProgress({ state: 'UPLOADING', items: [img(1000, 900)] })
  const afterRestart = overallProgress({ state: 'PREPARING', items: [img(1000, 0)], maxPct: before.pct })
  assert.ok(afterRestart.pct >= before.pct)
  assert.equal(monotonic(60, 40), 60)
  assert.equal(monotonic(60, 70), 70)
  assert.equal(monotonic(60, 140), 100)
})

test('paused and failed freeze at the last value and keep a bar, not a spinner', () => {
  const frozen = overallProgress({ state: 'PAUSED', resumeState: 'UPLOADING', items: [img(1000, 400)], maxPct: 46 })
  assert.equal(frozen.determinate, true)
  assert.equal(frozen.pct, 46)
  const failed = overallProgress({ state: 'FAILED_RETRYABLE', resumeState: 'UPLOADING', items: [img(1000, 400)], maxPct: 46 })
  assert.equal(failed.pct, 46)
})

test('ETA: none in the first 3 s, then smoothed, updated at most once a second', () => {
  let s = newEta(0)
  s = updateEta(s, 1000, 100_000, 1_000_000)
  s = updateEta(s, 2000, 200_000, 1_000_000)
  assert.equal(s.eta, null, 'warm-up')
  s = updateEta(s, ETA_WARMUP_MS + 100, 300_000, 1_000_000)
  assert.ok(s.eta > 0, 'first ETA after warm-up')
  const first = s.eta
  // a sample 100 ms later must not move the published value (≤ 1 update / s)
  const quick = updateEta(s, ETA_WARMUP_MS + 200, 310_000, 1_000_000)
  assert.equal(quick.eta, first)
  // a big throughput change moves it only partly (smoothing)
  const later = updateEta(quick, ETA_WARMUP_MS + 1300, 311_000, 1_000_000)
  assert.ok(later.eta > first && later.eta < (1_000_000 - 311_000) / later.rate)
})

test('ETA is zero when done and formats seconds vs minutes', () => {
  let s = newEta(0)
  s = updateEta(s, 5000, 1_000_000, 1_000_000)
  assert.equal(s.eta, 0)
  assert.equal(formatEta(0), null)
  assert.deepEqual(formatEta(42.4), { unit: 'seconds', value: 42 })
  assert.deepEqual(formatEta(59), { unit: 'seconds', value: 59 })
  assert.deepEqual(formatEta(61), { unit: 'minutes', value: 2 })
  assert.equal(formatEta(null), null)
  assert.equal(formatEta(Number.NaN), null)
})

test('announcements: every 10 % and on state change, not every percent', () => {
  assert.equal(shouldAnnounce({ pct: 11, state: 'UPLOADING' }, { pct: 14, state: 'UPLOADING' }), false)
  assert.equal(shouldAnnounce({ pct: 19, state: 'UPLOADING' }, { pct: 21, state: 'UPLOADING' }), true)
  assert.equal(shouldAnnounce({ pct: 40, state: 'UPLOADING' }, { pct: 40, state: 'PAUSED' }), true)
})

test('backoff grows exponentially with jitter, is capped, and gives up', () => {
  const lo = a => backoffMs(a, 0)
  const hi = a => backoffMs(a, 0.999999)
  assert.ok(lo(1) >= RETRY.baseMs * 0.75 - 1 && hi(1) <= RETRY.baseMs * 1.25 + 1)
  assert.ok(lo(2) > hi(1) * 0.9)
  assert.ok(hi(20) <= RETRY.capMs * 1.25 + 1)
  assert.equal(shouldGiveUp(RETRY.maxAttempts - 1), false)
  assert.equal(shouldGiveUp(RETRY.maxAttempts), true)
})
