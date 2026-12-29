// Delete with Undo: optimistic removal, one request, failure keeps the post, restore in place.
// Run: npm run test:postactions
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDeleteFlow, UNDO_MS } from '../postDeleteFlow.ts'
import { reinsertAt } from '../../../../shared/hooks/usePaged.ts'
import { notePostDeleted, notePostRestored, isPostDeleted, subscribeToPostDeletes, subscribeToPostRestores } from '../../../feeds/components/postTombstones.ts'
import { daysLeft, typeKey, featureMissing, restoreFailure, KEEP_DAYS } from '../deleted.ts'

/** A fake world: a list that mirrors the tombstone hooks, and a server. */
function world({ removeImpl, restoreImpl } = {}) {
  const calls = { remove: 0, restore: 0 }
  const log = []
  const state = { deleted: [], failed: [], restored: [], tracked: 0, open: 0 }
  let rows = ['a', 'b', 'c', 'd']
  const stash = new Map()
  const drop = id => { const i = rows.indexOf(id); if (i >= 0) { stash.set(id, i); rows = rows.filter(r => r !== id) } }
  const back = id => { if (stash.has(id)) { rows = reinsertAt(rows, id, stash.get(id), x => x); stash.delete(id) } }
  const flow = createDeleteFlow({
    remove: async id => { calls.remove++; return removeImpl ? removeImpl(id) : undefined },
    restore: async id => { calls.restore++; return restoreImpl ? restoreImpl(id) : undefined },
    noteDeleted: id => { log.push(`del:${id}`); drop(id) },
    noteRestored: id => { log.push(`res:${id}`); back(id) },
    isGone: e => Number(e?.status) === 404,
    onDeleted: (id, undo) => state.deleted.push({ id, undo }),
    onDeleteFailed: (id, e) => state.failed.push({ id, e }),
    onRestored: id => state.restored.push(id),
    onRestoreFailed: () => {},
    track: () => { state.tracked++; state.open++; return () => { state.open-- } },
  })
  return { flow, calls, state, log, rows: () => rows }
}

test('delete removes the post at once, sends one request, offers Undo', async () => {
  const w = world()
  const p = w.flow.delete('b')
  assert.deepEqual(w.rows(), ['a', 'c', 'd'], 'optimistic: gone before the server answered')
  assert.equal(await p, 'deleted')
  assert.equal(w.calls.remove, 1)
  assert.equal(w.state.deleted.length, 1)
  assert.equal(UNDO_MS, 10000)
})

test('Undo restores the post in its old place, with one restore request', async () => {
  const w = world()
  await w.flow.delete('c')
  assert.deepEqual(w.rows(), ['a', 'b', 'd'])
  assert.equal(await w.flow.undo('c'), 'restored')
  assert.deepEqual(w.rows(), ['a', 'b', 'c', 'd'])
  assert.equal(w.calls.restore, 1)
  assert.deepEqual(w.state.restored, ['c'])
})

test('Undo twice sends one request', async () => {
  const w = world()
  await w.flow.delete('a')
  const [x, y] = await Promise.all([w.flow.undo('a'), w.flow.undo('a')])
  assert.deepEqual([x, y].sort(), ['busy', 'restored'])
  assert.equal(w.calls.restore, 1)
})

test('a double tap on Delete sends one request, in flight or after', async () => {
  const w = world()
  const [x, y] = await Promise.all([w.flow.delete('b'), w.flow.delete('b')])
  assert.deepEqual([x, y].sort(), ['busy', 'deleted'])
  assert.equal(await w.flow.delete('b'), 'busy', 'a late tap after success is still ignored')
  assert.equal(w.calls.remove, 1)
  assert.equal(w.state.deleted.length, 1, 'one toast')
})

test('a failed delete keeps the post: it comes back in place and the person is told', async () => {
  const w = world({ removeImpl: async () => { throw Object.assign(new Error('x'), { status: 500 }) } })
  assert.equal(await w.flow.delete('b'), 'failed')
  assert.deepEqual(w.rows(), ['a', 'b', 'c', 'd'])
  assert.equal(w.state.failed.length, 1)
  assert.equal(w.state.deleted.length, 0, 'no "Post deleted" toast')
  assert.equal(await w.flow.delete('b'), 'failed', 'and it can be tried again')
  assert.equal(w.calls.remove, 2)
})

test('a 404 on delete counts as success (the post is already gone)', async () => {
  const w = world({ removeImpl: async () => { throw Object.assign(new Error('x'), { status: 404 }) } })
  assert.equal(await w.flow.delete('d'), 'deleted')
  assert.deepEqual(w.rows(), ['a', 'b', 'c'])
})

test('a failed Undo leaves the post deleted', async () => {
  const w = world({ restoreImpl: async () => { throw new Error('offline') } })
  await w.flow.delete('b')
  assert.equal(await w.flow.undo('b'), 'failed')
  assert.deepEqual(w.rows(), ['a', 'c', 'd'])
})

test('every request is tracked as busy and released', async () => {
  const w = world()
  await w.flow.delete('a'); await w.flow.undo('a')
  assert.equal(w.state.tracked, 2)
  assert.equal(w.state.open, 0)
  const f = world({ removeImpl: async () => { throw new Error('x') } })
  await f.flow.delete('a')
  assert.equal(f.state.open, 0, 'released even on failure')
})

test('reinsertAt: clamps the index and never duplicates', () => {
  assert.deepEqual(reinsertAt(['a', 'c'], 'b', 1, x => x), ['a', 'b', 'c'])
  assert.deepEqual(reinsertAt(['a'], 'z', 9, x => x), ['a', 'z'])
  assert.deepEqual(reinsertAt(['a'], 'z', -4, x => x), ['z', 'a'])
  const same = ['a', 'b']
  assert.equal(reinsertAt(same, 'a', 0, x => x), same)
})

test('tombstones: delete then restore reach every list, and the set stays honest', () => {
  const seen = []
  const off1 = subscribeToPostDeletes(id => seen.push(`d${id}`))
  const off2 = subscribeToPostRestores(id => seen.push(`r${id}`))
  notePostDeleted('p1')
  assert.ok(isPostDeleted('p1'))
  notePostDeleted('p1')                               // idempotent: no second broadcast
  notePostRestored('p1')
  assert.ok(!isPostDeleted('p1'), 'a restored post is no longer dead, so a later list mount keeps it')
  notePostRestored('p1')
  assert.deepEqual(seen, ['dp1', 'rp1', 'rp1'])
  off1(); off2()
})

test('Recently deleted: days left, type labels, an old server hides the feature', () => {
  const now = Date.parse('2026-12-30T12:00:00Z')
  assert.equal(daysLeft('2027-01-29T12:00:00Z', now), 30)
  assert.equal(daysLeft('2027-01-02T00:00:00Z', now), 3)
  assert.equal(daysLeft('2026-12-29T00:00:00Z', now), 0)
  assert.equal(daysLeft(null, now), KEEP_DAYS)
  assert.equal(typeKey('REEL'), 'post.type.REEL')
  assert.equal(typeKey('something new'), 'post.type.other')
  assert.equal(featureMissing({ status: 404 }), true)
  assert.equal(featureMissing({ status: 405 }), true)
  assert.equal(featureMissing({ status: 500 }), false)
  assert.equal(featureMissing(null), false)
})

test('restore after Delete forever is 404: the post is no longer available, the row leaves', () => {
  assert.equal(restoreFailure({ status: 404 }), 'gone')
  assert.equal(restoreFailure({ status: 500 }), 'failed')
  assert.equal(restoreFailure(new Error('offline')), 'failed')
})
