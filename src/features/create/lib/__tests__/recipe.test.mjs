// Resume recipes: what lets a reel / story publish survive a force-quit. Run: node --test src/features/create/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import { partsFromFormData, isPersistable, recipeFileUris, toFormData, readRecipe, isFilePart } from '../recipe.ts'
import { emptyQueue, reduce, normalizeAfterRestart, serializeQueue, deserializeQueue, trackerJobs, pendingForAccount } from '../queueReducer.ts'

// a stand-in for React Native's FormData.getParts()
const rnForm = (parts) => ({ getParts: () => parts })
const reelParts = [
  { fieldName: 'postType', string: 'REEL' },
  { fieldName: 'visibility', string: 'PUBLIC' },
  { fieldName: 'textContent', string: 'caption ✓ كورد' },
  { fieldName: 'files[]', uri: 'file:///cache/clip.mp4', name: 'clip.mp4', type: 'video/mp4', headers: { 'content-type': 'video/mp4' } },
  { fieldName: 'files[]', uri: 'file:///cache/cover.jpg', name: 'cover.jpg', type: 'image/jpeg' },
]

test('parts are read from RN getParts() in their ORIGINAL order, files as {uri,name,type}', () => {
  const parts = partsFromFormData(rnForm(reelParts))
  assert.deepEqual(parts.map(p => p.name), ['postType', 'visibility', 'textContent', 'files[]', 'files[]'])
  assert.equal(parts[2].value, 'caption ✓ كورد')
  assert.deepEqual(parts[3].file, { uri: 'file:///cache/clip.mp4', name: 'clip.mp4', type: 'video/mp4' })
  assert.ok(isFilePart(parts[3]) && !isFilePart(parts[0]))
})

test('the legacy _parts shape works too, and anything unreadable is dropped, never thrown', () => {
  const parts = partsFromFormData({ _parts: [['a', 'b'], ['media', { uri: 'file:///x.jpg', name: 'x.jpg', type: 'image/jpeg' }], ['bad', 5], [7, 'x']] })
  assert.equal(parts.length, 2)
  assert.deepEqual(partsFromFormData(null), [])
  assert.deepEqual(partsFromFormData({ getParts() { throw new Error('boom') } }), [])
})

test('only a recipe whose files are all on this device is persistable', () => {
  const ok = { v: 1, endpoint: 'REEL', parts: partsFromFormData(rnForm(reelParts)) }
  assert.equal(isPersistable(ok), true)
  assert.equal(isPersistable({ ...ok, parts: ok.parts.filter(p => !isFilePart(p)) }), false)       // text only: nothing to resume
  const remote = { ...ok, parts: [...ok.parts, { name: 'files[]', file: { uri: 'https://x/y.jpg', name: 'y', type: 'image/jpeg' } }] }
  assert.equal(isPersistable(remote), false)
  assert.equal(isPersistable(null), false)
  assert.equal(isPersistable({ v: 2, endpoint: 'REEL', parts: ok.parts }), false)
})

test('toFormData rebuilds the same parts in the same order', () => {
  const recipe = { v: 1, endpoint: 'REEL', parts: partsFromFormData(rnForm(reelParts)) }
  class Fake { constructor() { this.calls = [] } append(n, v) { this.calls.push([n, v]) } }
  const fd = toFormData(recipe, Fake)
  assert.deepEqual(fd.calls.map(c => c[0]), ['postType', 'visibility', 'textContent', 'files[]', 'files[]'])
  assert.equal(fd.calls[0][1], 'REEL')
  assert.deepEqual(fd.calls[3][1], { uri: 'file:///cache/clip.mp4', name: 'clip.mp4', type: 'video/mp4' })
  assert.deepEqual(recipeFileUris(recipe), ['file:///cache/clip.mp4', 'file:///cache/cover.jpg'])
})

test('a recipe survives JSON (the queue is stored as JSON) and readRecipe is tolerant', () => {
  const recipe = {
    v: 1, endpoint: 'STORY', parts: partsFromFormData(rnForm(reelParts)),
    after: { poll: { question: 'q', optionA: 'a', optionB: 'b' } },
    tryImageById: { visibility: 'PUBLIC', text: 'hi', lifetimeHours: 24 },
  }
  assert.deepEqual(readRecipe(JSON.parse(JSON.stringify(recipe))), recipe)
  assert.equal(readRecipe({ v: 1, endpoint: 'AVATAR', parts: [] }), null)
  assert.equal(readRecipe('nope'), null)
  const dirty = readRecipe({ v: 1, endpoint: 'REEL', parts: [{ name: 'a', value: 'b' }, { name: 'c' }, null, { name: 'f', file: { uri: 'file:///f' } }] })
  assert.equal(dirty.parts.length, 2)
  assert.equal(dirty.parts[1].file.type, 'application/octet-stream')
})

const reelJob = (extra = {}) => ({
  id: 'j1', accountId: 'A', kind: 'REEL', state: 'UPLOADING', idempotencyKey: 'vol-1', createdAt: 1, updatedAt: 1, label: 'Reel',
  items: [{ id: 'clip', position: 0, mediaKind: 'VIDEO', uri: 'file:///cache/clip.mp4', bytesTotal: 100, bytesConfirmed: 40, state: 'UPLOADING' }],
  payload: { volatile: true, execId: 'e1', resume: { v: 1, endpoint: 'REEL', parts: partsFromFormData(rnForm(reelParts)) } },
  maxPct: 40, attempts: 0, ...extra,
})

test('a reel that was uploading when the app was killed comes back PAUSED(RESTART) with its recipe intact', () => {
  let q = reduce(emptyQueue(), { type: 'ENQUEUE', job: reelJob() })
  const raw = serializeQueue(q, 'A')
  const back = normalizeAfterRestart(deserializeQueue(raw, 'A'), 10_000)
  const j = back.jobs.j1
  assert.equal(j.state, 'PAUSED')
  assert.equal(j.pausedReason, 'RESTART')
  assert.equal(j.resumeState, 'UPLOADING')
  assert.deepEqual(readRecipe(j.payload.resume).parts.map(p => p.name), ['postType', 'visibility', 'textContent', 'files[]', 'files[]'])
  assert.equal(j.maxPct, 40)                                   // the bar never goes backwards across a restart
})

test('another account never replays it, and a finished reel is not resurrected as working', () => {
  const q = reduce(emptyQueue(), { type: 'ENQUEUE', job: reelJob() })
  assert.deepEqual(deserializeQueue(serializeQueue(q, 'A'), 'B').order, [])
  const done = reduce(emptyQueue(), { type: 'ENQUEUE', job: reelJob({ state: 'PUBLISHED' }) })
  assert.equal(normalizeAfterRestart(deserializeQueue(serializeQueue(done, 'A'), 'A'), 2).jobs.j1.state, 'PUBLISHED')
})

test('a resumed-and-paused reel still shows in the tracker and counts for the sign-out guard', () => {
  const q = normalizeAfterRestart(deserializeQueue(serializeQueue(reduce(emptyQueue(), { type: 'ENQUEUE', job: reelJob() }), 'A'), 'A'), 5)
  assert.equal(trackerJobs(q, 'A', 3, 6).shown.length, 1)
  // PAUSED is an ACTIVE state: signing out must warn about it, because it WILL upload when the app is next open
  assert.deepEqual(pendingForAccount(q, 'A').map(j => j.id), ['j1'])
  assert.deepEqual(pendingForAccount(q, 'B'), [])
})

test('chat attachments are mirrored on the uploads page but kept off the feed tracker', () => {
  const chat = reelJob({ id: 'c1', kind: 'CHAT_ATTACHMENT', label: 'Photo', payload: { volatile: true, execId: 'x' } })
  let q = reduce(emptyQueue(), { type: 'ENQUEUE', job: chat })
  q = reduce(q, { type: 'ENQUEUE', job: reelJob({ id: 'r1', idempotencyKey: 'vol-2' }) })
  assert.deepEqual(trackerJobs(q, 'A', 3, 5).shown.map(j => j.id), ['r1'])        // the reel shows, the chat photo does not
  assert.equal(trackerJobs(q, 'A', 3, 5).extra, 0)
  assert.deepEqual(pendingForAccount(q, 'A').map(j => j.id).sort(), ['c1', 'r1'])  // …but both still count for the sign-out guard
})
