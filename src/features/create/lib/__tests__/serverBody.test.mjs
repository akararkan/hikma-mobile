// POST /api/v1/publish-jobs body. Run: node --test src/features/create/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import { serverBody } from '../serverBody.ts'

const UUID = '123e4567-e89b-42d3-a456-426614174000'
const job = (over = {}) => ({
  kind: 'POST', draftId: UUID,
  items: [{ id: 'i1', mediaKind: 'IMAGE', bytesTotal: 1000, contentHash: null }, { id: 'i2', mediaKind: 'VIDEO', bytesTotal: 5000, contentHash: 'abc' }],
  payload: { postType: 'IMAGE', visibility: 'PUBLIC', text: 'hi', layout: { mode: 'FIT', frameMode: 'AUTO' }, itemMeta: { i1: { width: 800, height: 600, fitMode: 'FILL', focal: { x: 0.2, y: 0.8 } } } },
  ...over,
})

test('shape matches PublishJobDtos.CreateJobRequest (kind, items[], layout, post, draftId, autoStart)', () => {
  const b = serverBody(job())
  assert.deepEqual(Object.keys(b).sort(), ['autoStart', 'draftId', 'items', 'kind', 'layout', 'post'])
  assert.equal(b.autoStart, true)
  assert.equal(b.items.length, 2)
  assert.deepEqual(b.items[0], { mediaKind: 'IMAGE', bytesTotal: 1000, width: 800, height: 600, durationMs: null, contentHash: null, fitMode: 'FILL', focal: { x: 0.2, y: 0.8 }, altText: null })
  assert.equal(b.items[1].mediaKind, 'VIDEO')
  assert.deepEqual(b.items[1].focal, { x: 0.5, y: 0.5 })
  assert.equal(b.post.postType, 'IMAGE')
  assert.equal(typeof b.post.allowDownload, 'boolean')
})

test('draftId is a UUID or null — a legacy local id would fail the JSON bind (400 MALFORMED_JSON)', () => {
  assert.equal(serverBody(job()).draftId, UUID)
  assert.equal(serverBody(job({ draftId: 'mxx2zph0-3hwb8lzm' })).draftId, null)
  assert.equal(serverBody(job({ draftId: null })).draftId, null)
  assert.equal(serverBody(job({ draftId: undefined })).draftId, null)
})

test('the body survives JSON.stringify without undefined holes and no numbers-as-strings', () => {
  const b = serverBody(job())
  const round = JSON.parse(JSON.stringify(b))
  assert.deepEqual(round, b)
  for (const it of round.items) assert.equal(typeof it.bytesTotal, 'number')
})

test('non-POST kinds carry no post block', () => {
  const b = serverBody(job({ kind: 'REEL' }))
  assert.equal('post' in b, false)
})
