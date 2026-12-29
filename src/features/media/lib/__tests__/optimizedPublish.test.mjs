// New-pipeline (by-id) publishing. Run: node --test src/features/media/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  shouldFallBack, isNotReady, allOptimizable, publishByImageIds, waitDisplayable, createWhenReady,
} from '../optimizedPublish.ts'

const img = (mimeType = 'image/jpeg') => ({ uri: 'file:///a.jpg', mimeType, type: 'image' })
const err = (p) => Object.assign(new Error(p.code || 'x'), p)
const ACTIVE = { images: { uploadApi: 'OPTIMIZED', acceptedMime: ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'] } }

function deps({ caps = ACTIVE, upload, statuses = {} } = {}) {
  let n = 0
  return {
    capabilities: async () => caps,
    upload: upload || (async () => ({ optimized: true, mediaId: `img-${++n}` })),
    imageStatus: async id => ({ status: (statuses[id] && statuses[id].shift()) || 'PARTIAL' }),
  }
}

test('fallback / not-ready classification', () => {
  assert.equal(shouldFallBack(err({ code: 'IMAGE_PIPELINE_NOT_ACTIVE', status: 400 })), true)
  for (const s of [404, 405, 501, 503]) assert.equal(shouldFallBack(err({ status: s })), true)
  assert.equal(shouldFallBack(err({ status: 400, code: 'MEDIA_NOT_READY' })), false)
  assert.equal(isNotReady(err({ code: 'MEDIA_NOT_READY' })), true)
})

test('picker assets: mime from mimeType; GIF and video stay legacy', () => {
  assert.equal(allOptimizable([img(), img('image/png')], ACTIVE.images.acceptedMime), true)
  assert.equal(allOptimizable([img('image/gif')], ACTIVE.images.acceptedMime), false)
  assert.equal(allOptimizable([img(), { uri: 'x', mimeType: 'video/mp4' }], ACTIVE.images.acceptedMime), false)
  assert.equal(allOptimizable([{ uri: 'x', type: 'image' }], ACTIVE.images.acceptedMime), false)
})

test('pipeline off → fallback, nothing uploaded', async () => {
  let uploads = 0
  const r = await publishByImageIds([img()], async () => assert.fail('no create'),
    deps({ caps: null, upload: async () => { uploads++; return {} } }))
  assert.deepEqual(r, { fallback: true }); assert.equal(uploads, 0)
})

test('happy path: ids in order, after the images are displayable', async () => {
  let got
  const r = await publishByImageIds([img(), img()], async ids => { got = ids; return { id: 'p1' } },
    deps({ statuses: { 'img-1': ['PROCESSING', 'PARTIAL'] } }), { pollMs: 1 })
  assert.deepEqual(got, ['img-1', 'img-2']); assert.deepEqual(r, { created: { id: 'p1' } })
})

test('legacy-landed upload or IMAGE_PIPELINE_NOT_ACTIVE → fallback', async () => {
  assert.deepEqual(await publishByImageIds([img()], async () => ({}), deps({ upload: async () => ({ mediaId: 'L' }) })), { fallback: true })
  assert.deepEqual(await publishByImageIds([img()], async () => { throw err({ status: 400, code: 'IMAGE_PIPELINE_NOT_ACTIVE' }) }, deps()), { fallback: true })
})

test('MEDIA_NOT_READY retried then succeeds; rejection and 429 are thrown', async () => {
  let calls = 0
  const r = await createWhenReady(async () => { if (++calls < 3) throw err({ status: 400, code: 'MEDIA_NOT_READY' }); return 'ok' }, ['img-1'], deps(), { pollMs: 1 })
  assert.equal(r, 'ok'); assert.equal(calls, 3)
  await assert.rejects(publishByImageIds([img()], async () => ({}), deps({ statuses: { 'img-1': ['REJECTED'] } }), { pollMs: 1 }), e => e.status === 'REJECTED')
  await assert.rejects(publishByImageIds([img()], async () => { throw err({ status: 429, code: 'RATE_LIMITED' }) }, deps(), { pollMs: 1 }), e => e.code === 'RATE_LIMITED')
})

test('waitDisplayable gives up after its bound', async () => {
  let t = 0
  assert.equal(await waitDisplayable(['a'], deps({ statuses: { a: Array(50).fill('PROCESSING') } }), { pollMs: 1, maxWaitMs: 5, now: () => (t += 3) }), false)
})
