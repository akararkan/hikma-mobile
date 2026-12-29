// Queue reducer, persistence, drafts, steps. Run: node --test src/features/create/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  emptyQueue, reduce, findByKey, normalizeAfterRestart, trackerJobs, pendingForAccount, serializeQueue, deserializeQueue,
  queueKey, contentKey, reusableUploads,
} from '../queueReducer.ts'
import {
  emptyData, serializeDrafts, deserializeDrafts, upsertDraft, removeDraft, isEmptyDraft, markMissing, hasMissing, cleanData, sortDrafts, serverDraftsOf, draftFromServer, mergeServerDrafts,
} from '../drafts.ts'
import { stepInfo, nextStep, prevStep, routeFor, parseCreateLink, itemHint, ratioLabel, moveItem, conflictingFlow, MAX_VIDEO_BYTES } from '../steps.ts'

const mk = (id, extra = {}) => ({
  id, accountId: 'A', kind: 'POST', state: 'DRAFT', idempotencyKey: `k-${id}`, createdAt: 1, updatedAt: 1,
  label: 'Post', items: [], payload: {}, maxPct: 0, attempts: 0, ...extra,
})

test('enqueue is idempotent per (account, key): a double Share tap makes one job', () => {
  const meta = {}
  let q = reduce(emptyQueue(), { type: 'ENQUEUE', job: mk('1', { idempotencyKey: 'flow-9' }) })
  q = reduce(q, { type: 'ENQUEUE', job: mk('2', { idempotencyKey: 'flow-9' }) }, meta)
  assert.deepEqual(q.order, ['1']); assert.equal(meta.duplicateOf, '1')
  // another account with the same key is a different job
  q = reduce(q, { type: 'ENQUEUE', job: mk('3', { accountId: 'B', idempotencyKey: 'flow-9' }) })
  assert.deepEqual(q.order, ['1', '3'])
  assert.equal(findByKey(q, 'B', 'flow-9').id, '3')
})

test('transitions go through the machine; illegal ones are refused with a reason', () => {
  let q = reduce(emptyQueue(), { type: 'ENQUEUE', job: mk('1') })
  const meta = {}
  q = reduce(q, { type: 'TRANSITION', id: '1', to: 'PUBLISHED', now: 2 }, meta)
  assert.equal(q.jobs['1'].state, 'DRAFT'); assert.match(meta.rejected, /illegal/)
  q = reduce(q, { type: 'TRANSITION', id: '1', to: 'PREPARING', now: 3 })
  assert.equal(q.jobs['1'].state, 'PREPARING')
})

test('maxPct is a ratchet — patches can raise it, never lower it', () => {
  let q = reduce(emptyQueue(), { type: 'ENQUEUE', job: mk('1', { maxPct: 40 }) })
  q = reduce(q, { type: 'PATCH', id: '1', patch: { maxPct: 10 }, now: 2 })
  assert.equal(q.jobs['1'].maxPct, 40)
  q = reduce(q, { type: 'PATCH', id: '1', patch: { maxPct: 70 }, now: 3 })
  assert.equal(q.jobs['1'].maxPct, 70)
})

test('item patches and removal', () => {
  const job = mk('1', { items: [{ id: 'i1', position: 0, mediaKind: 'IMAGE', uri: 'file:///a', bytesTotal: 10, bytesConfirmed: 0, state: 'PENDING' }] })
  let q = reduce(emptyQueue(), { type: 'ENQUEUE', job })
  q = reduce(q, { type: 'ITEM', id: '1', itemId: 'i1', patch: { bytesConfirmed: 7 } })
  assert.equal(q.jobs['1'].items[0].bytesConfirmed, 7)
  q = reduce(q, { type: 'REMOVE', id: '1' })
  assert.deepEqual(q, emptyQueue())
})

test('after an app kill, working jobs become PAUSED(RESTART) at their phase; others stay', () => {
  let q = emptyQueue()
  for (const [id, state] of [['a', 'UPLOADING'], ['b', 'COMPRESSING'], ['c', 'PROCESSING'], ['d', 'FAILED_RETRYABLE'], ['e', 'CANCELLED']]) {
    q = reduce(q, { type: 'ENQUEUE', job: mk(id, { state }) })
  }
  const h = normalizeAfterRestart(q, 1000)
  assert.equal(h.jobs.a.state, 'PAUSED'); assert.equal(h.jobs.a.resumeState, 'UPLOADING'); assert.equal(h.jobs.a.pausedReason, 'RESTART')
  assert.equal(h.jobs.b.resumeState, 'COMPRESSING')
  assert.equal(h.jobs.c.state, 'PROCESSING')
  assert.equal(h.jobs.d.state, 'FAILED_RETRYABLE')
  assert.equal(h.jobs.e, undefined)
})

test('old PUBLISHED history is pruned after a day', () => {
  const q = reduce(emptyQueue(), { type: 'ENQUEUE', job: mk('p', { state: 'PUBLISHED', updatedAt: 0 }) })
  assert.equal(normalizeAfterRestart(q, 25 * 3600 * 1000).jobs.p, undefined)
  assert.ok(normalizeAfterRestart(q, 3600 * 1000).jobs.p)
})

test('queue persistence round-trips, is per account and tolerates garbage', () => {
  let q = emptyQueue()
  q = reduce(q, { type: 'ENQUEUE', job: mk('1', { state: 'UPLOADING' }) })
  q = reduce(q, { type: 'ENQUEUE', job: mk('2', { accountId: 'B' }) })
  const raw = serializeQueue(q, 'A')
  const back = deserializeQueue(raw, 'A')
  assert.deepEqual(back.order, ['1'])
  assert.equal(back.jobs['1'].state, 'UPLOADING')
  assert.deepEqual(deserializeQueue(raw, 'B').order, [], 'never replays another account’s job')
  for (const bad of [null, '', '{', '[]', '{"v":99,"jobs":[]}', '{"v":1,"jobs":[1,{"id":5}]}']) assert.deepEqual(deserializeQueue(bad, 'A'), emptyQueue())
  assert.match(queueKey('A'), /nibras_publish_queue_v1:A/)
})

test('tracker: needs-attention first, then newest; at most 3 then "+N more"', () => {
  let q = emptyQueue()
  q = reduce(q, { type: 'ENQUEUE', job: mk('1', { state: 'UPLOADING', createdAt: 1 }) })
  q = reduce(q, { type: 'ENQUEUE', job: mk('2', { state: 'UPLOADING', createdAt: 2 }) })
  q = reduce(q, { type: 'ENQUEUE', job: mk('3', { state: 'FAILED_RETRYABLE', createdAt: 0 }) })
  q = reduce(q, { type: 'ENQUEUE', job: mk('4', { state: 'PAUSED', createdAt: 4 }) })
  q = reduce(q, { type: 'ENQUEUE', job: mk('5', { state: 'DRAFT', createdAt: 5 }) })
  const t = trackerJobs(q, 'A', 3, 10)
  assert.deepEqual(t.shown.map(j => j.id), ['3', '4', '2'])
  assert.equal(t.extra, 1)
  // another account's jobs never show
  assert.equal(trackerJobs(q, 'Z', 3, 10).shown.length, 0)
})

test('a just-published job lingers briefly then leaves the tracker', () => {
  const q = reduce(emptyQueue(), { type: 'ENQUEUE', job: mk('1', { state: 'PUBLISHED', updatedAt: 1000 }) })
  assert.equal(trackerJobs(q, 'A', 3, 5000).shown.length, 1)
  assert.equal(trackerJobs(q, 'A', 3, 20000).shown.length, 0)
})

test('sign-out guard counts only jobs that would still upload', () => {
  let q = emptyQueue()
  for (const [id, state] of [['a', 'UPLOADING'], ['b', 'PAUSED'], ['c', 'PROCESSING'], ['d', 'PUBLISHED'], ['e', 'FAILED_RETRYABLE']]) {
    q = reduce(q, { type: 'ENQUEUE', job: mk(id, { state }) })
  }
  assert.deepEqual(pendingForAccount(q, 'A').map(j => j.id).sort(), ['a', 'b'])
})

test('same bytes are recognised by content hash + size; unhashed items never match', () => {
  const items = [
    { id: 'x', contentHash: 'abc', bytesTotal: 10 }, { id: 'y', contentHash: 'abc', bytesTotal: 11 }, { id: 'z', bytesTotal: 10 },
  ]
  assert.equal(contentKey(items[0]), 'abc:10')
  assert.equal(contentKey(items[2]), null)
  const found = reusableUploads(items, { 'abc:10': { mediaId: 'm1', uploadedAt: 1 } })
  assert.deepEqual(Object.keys(found), ['x'])
})

/* ---------- drafts ---------- */

const draft = (id, updatedAt, extra = {}) => ({ id, accountId: 'A', kind: 'POST', step: 'details', data: emptyData(), updatedAt, v: 1, ...extra })

test('drafts serialize, sort newest first, upsert and remove', () => {
  let ds = []
  ds = upsertDraft(ds, draft('a', 1)); ds = upsertDraft(ds, draft('b', 5)); ds = upsertDraft(ds, draft('a', 9))
  assert.deepEqual(ds.map(d => d.id), ['a', 'b'])
  const back = deserializeDrafts(serializeDrafts(ds), 'A')
  assert.deepEqual(back.map(d => d.id), ['a', 'b'])
  assert.deepEqual(removeDraft(ds, 'a').map(d => d.id), ['b'])
  assert.deepEqual(sortDrafts([draft('x', 1), draft('y', 2)]).map(d => d.id), ['y', 'x'])
})

test('draft deserialization is per account, tolerant, and fills defaults', () => {
  assert.deepEqual(deserializeDrafts(serializeDrafts([draft('a', 1)]), 'B'), [])
  for (const bad of [null, '', '{', '{"v":2,"drafts":[]}', '{"v":1,"drafts":[{"id":"x","accountId":"A","kind":"NOPE"}]}']) assert.deepEqual(deserializeDrafts(bad, 'A'), [])
  const d = cleanData({ items: [{ id: 'i', uri: 'file:///a.jpg', mediaKind: 'VIDEO', width: 10, junk: 1 }, { nope: 1 }], caption: 5, settings: { commentsOff: true } })
  assert.equal(d.items.length, 1); assert.equal(d.items[0].mediaKind, 'VIDEO'); assert.equal(d.caption, '')
  assert.equal(d.settings.commentsOff, true); assert.equal(d.settings.allowDownload, false)
  assert.equal(d.audience, 'PUBLIC')
})

test('an empty flow closes without asking; a draft whose media vanished is marked, not broken', () => {
  assert.equal(isEmptyDraft(emptyData()), true)
  assert.equal(isEmptyDraft({ ...emptyData(), caption: '  ' }), true)
  assert.equal(isEmptyDraft({ ...emptyData(), caption: 'hi' }), false)
  const withItems = draft('a', 1, { data: { ...emptyData(), items: [{ id: '1', uri: 'file:///gone.jpg', mediaKind: 'IMAGE' }, { id: '2', uri: 'file:///here.jpg', mediaKind: 'IMAGE' }] } })
  const marked = markMissing(withItems, uri => uri.endsWith('here.jpg'))
  assert.equal(marked.data.items[0].missing, true); assert.equal(marked.data.items[1].missing, undefined)
  assert.equal(hasMissing(marked.data), true)
  assert.equal(markMissing(marked, uri => true).data.items[0].missing, false, 'a restored file clears the flag')
})

/* ---------- steps ---------- */

test('step math, routes and deep links', () => {
  assert.deepEqual(stepInfo('POST', 'layout'), { index: 3, total: 4 })
  assert.deepEqual(stepInfo('REEL', 'details'), { index: 3, total: 3 })
  assert.equal(nextStep('POST', 'details'), null); assert.equal(prevStep('POST', 'pick'), null)
  assert.equal(nextStep('STORY', 'camera'), 'edit'); assert.equal(prevStep('STORY', 'audience'), 'edit')
  assert.equal(routeFor('REEL', 'record'), '/create/reel/record')
  assert.equal(parseCreateLink('ikamobileapp://create/post'), '/create/post/pick')
  assert.equal(parseCreateLink('nibras://create/story'), '/create/story/camera')
  assert.equal(parseCreateLink('https://nibras.example/create/reel/details'), '/create/reel/details')
  assert.equal(parseCreateLink('ikamobileapp://create/post/bogus'), '/create/post/pick')
  assert.equal(parseCreateLink('ikamobileapp://create/research'), null)
  assert.equal(parseCreateLink('ikamobileapp://post/1'), null)
})

test('one create flow at a time', () => {
  assert.equal(conflictingFlow(null, 'POST'), false)
  assert.equal(conflictingFlow('POST', 'POST'), false)
  assert.equal(conflictingFlow('POST', 'REEL'), true)
})

test('item hints: video over 30 MiB needs compression, too-long is flagged, photos are fine', () => {
  assert.equal(itemHint({ mediaKind: 'IMAGE', bytes: 99_000_000 }), 'OK')
  assert.equal(itemHint({ mediaKind: 'VIDEO', bytes: MAX_VIDEO_BYTES }), 'OK')
  assert.equal(itemHint({ mediaKind: 'VIDEO', bytes: MAX_VIDEO_BYTES + 1 }), 'COMPRESS')
  assert.equal(itemHint({ mediaKind: 'VIDEO', bytes: 10, durationMs: 100_000 }, 90_000), 'TOO_LONG')
})

test('ratio labels and reordering', () => {
  assert.equal(ratioLabel(1080, 1350), '4:5'); assert.equal(ratioLabel(1080, 1080), '1:1'); assert.equal(ratioLabel(1920, 1080), '16:9')
  assert.equal(ratioLabel(1080, 1920), '9:16'); assert.equal(ratioLabel(0, 10), '')
  assert.equal(ratioLabel(3000, 1000), '3:1'); assert.equal(ratioLabel(1000, 6000), '1:6')
  assert.deepEqual(moveItem([1, 2, 3, 4], 0, 2), [2, 3, 1, 4])
  assert.deepEqual(moveItem([1, 2, 3], 5, 0), [1, 2, 3])
})

/* ---------- post job building ---------- */
import { buildPostJob, submitBlock, draftDataFromJob } from '../postJob.ts'

const dataWith = (items, extra = {}) => ({ ...emptyData(), items, ...extra })
const it = (id, extra = {}) => ({ id, uri: `file:///${id}.jpg`, mediaKind: 'IMAGE', bytes: 1000, name: `${id}.jpg`, mime: 'image/jpeg', ...extra })

test('a post draft becomes a job: items, payload, visibility mapping, missing items left out', () => {
  const d = dataWith([it('a'), it('b', { missing: true }), it('c', { mediaKind: 'VIDEO', mime: 'video/mp4', bytes: 5000, durationMs: 9000 })],
    { caption: 'hello', audience: 'FOLLOWERS', settings: { commentsOff: true, hideLikeCount: false, allowDownload: false } })
  const { input } = buildPostJob(d, 'draft-1')
  assert.equal(input.kind, 'POST'); assert.equal(input.draftId, 'draft-1'); assert.equal(input.thumbUri, 'file:///a.jpg')
  assert.deepEqual(input.items.map(x => x.id), ['a', 'c'])
  assert.equal(input.payload.postType, 'EMBEDDED'); assert.equal(input.payload.visibility, 'FOLLOWERS_ONLY'); assert.equal(input.payload.commentsOff, true)
  assert.equal(input.payload.itemMeta.c.durationMs, 9000)
  assert.equal(buildPostJob(dataWith([], { caption: 'only words' }), null).input.payload.postType, 'TEXT')
})

test('Share is blocked with a reason, in priority order', () => {
  assert.equal(submitBlock(emptyData(), 2200), 'EMPTY')
  assert.equal(submitBlock(dataWith([it('a', { missing: true })]), 2200), 'MISSING')
  assert.equal(submitBlock(dataWith([it('a')], { caption: 'x'.repeat(2201) }), 2200), 'CAPTION_LONG')
  assert.equal(submitBlock(dataWith([it('a')]), 2200, new Set(['a'])), 'TOO_LARGE')
  assert.equal(submitBlock(dataWith([it('a')], { caption: 'ok' }), 2200), null)
})

test('"Fix" rebuilds an editable draft from a failed job', () => {
  const job = {
    items: [{ id: 'a', uri: 'file:///a.mp4', mediaKind: 'VIDEO', bytesTotal: 40_000_000, name: 'a.mp4', mime: 'video/mp4' }],
    payload: { text: 'cap', visibility: 'FOLLOWERS_ONLY', commentsOff: true, itemMeta: { a: { durationMs: 12000, fitMode: 'FILL' } } },
  }
  const d = draftDataFromJob(job)
  assert.equal(d.caption, 'cap'); assert.equal(d.audience, 'FOLLOWERS'); assert.equal(d.items[0].durationMs, 12000); assert.equal(d.items[0].fitMode, 'FILL')
  assert.equal(d.settings.commentsOff, true)
})


const sd = (id, extra = {}) => ({
  id, kind: 'POST', updatedAt: '2026-12-20T10:00:00Z',
  data: { caption: `from server ${id}`, items: [{ id: 'i1', uri: 'file:///other-phone/a.jpg', mediaKind: 'IMAGE', width: 1000, height: 6000 }], layout: { mode: 'CAROUSEL' }, step: 'layout' }, ...extra,
})
const localDraft = (id, updatedAt, caption = 'local') => ({
  id, accountId: 'A', kind: 'POST', step: 'edit', data: { ...emptyData(), caption }, updatedAt, v: 1,
})

test('the server answers a page or a bare array; junk entries are ignored', () => {
  assert.equal(serverDraftsOf({ items: [sd('1'), { nope: true }, null] }).length, 1)
  assert.equal(serverDraftsOf([sd('1'), sd('2')]).length, 2)
  assert.deepEqual(serverDraftsOf(undefined), [])
  assert.deepEqual(serverDraftsOf({ items: 'x' }), [])
})

test('a server draft becomes a local one, step and layout kept, unknown kinds refused', () => {
  const d = draftFromServer(sd('1'), 'A')
  assert.equal(d.step, 'layout'); assert.equal(d.data.caption, 'from server 1'); assert.equal(d.data.layout.mode, 'CAROUSEL')
  assert.equal(d.updatedAt, Date.parse('2026-12-20T10:00:00Z'))
  assert.equal(draftFromServer(sd('2', { kind: 'CHAT' }), 'A'), null)
  assert.equal(draftFromServer(sd('3', { updatedAt: 'garbage' }), 'A').updatedAt, 0)
})

test('merge: a draft only on the server is brought across', () => {
  const m = mergeServerDrafts([], [sd('1')], 'A')
  assert.equal(m.changed, true); assert.deepEqual(m.fromServer, ['1']); assert.equal(m.drafts.length, 1)
})

test('merge: the same id keeps the NEWER edit, whichever side it is on', () => {
  const remoteNewer = mergeServerDrafts([localDraft('1', 1)], [sd('1')], 'A')
  assert.equal(remoteNewer.drafts[0].data.caption, 'from server 1'); assert.deepEqual(remoteNewer.fromServer, ['1'])
  const localNewer = mergeServerDrafts([localDraft('1', Date.parse('2027-01-01T00:00:00Z'))], [sd('1')], 'A')
  assert.equal(localNewer.changed, false); assert.equal(localNewer.drafts[0].data.caption, 'local')
})

test('merge: drafts only on this device are kept, the result is newest first, and nothing changes when there is nothing new', () => {
  const m = mergeServerDrafts([localDraft('L', Date.parse('2026-12-20T09:00:00Z'))], [sd('1')], 'A')
  assert.deepEqual(m.drafts.map(d => d.id), ['1', 'L'])         // server draft is newer
  const same = mergeServerDrafts([localDraft('1', Date.parse('2026-12-20T10:00:00Z'))], [sd('1')], 'A')
  assert.equal(same.changed, false)                              // equal timestamps: local stays
})

test('mergeServerDrafts: a draft this device deleted is not brought back from the server', () => {
  const m = mergeServerDrafts([], [sd('1'), sd('2')], 'A', new Set(['1']))
  assert.deepEqual(m.drafts.map(d => d.id), ['2'])
  assert.deepEqual(m.fromServer, ['2'])
})
