/* Row menus, confirm sheets, messages, queue ids and the bulk post delete with Undo. Run: npm run test:activitymanage */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  COMMENTS_CATEGORY, LIKES_CATEGORY, confirmPlan, createBulkPostDelete, likeRefFromQueueId, menuPlan, openTarget, pendingMessage,
  queueCategoryOf, queueIdOf, resultMessage, tombstoneKeys, undoMessage,
} from '../manageBulk.ts'
import { describeRow, firstLines } from '../manageRowText.ts'

const base = { available: true, audience: 'public', reviewState: null, editedAt: null, canEdit: true, canChangeAudience: true, content: null, comment: null, at: Date.parse('2026-12-20T10:00:00.123Z') }
const item = (tab, kind, id, extra = {}) => ({ ...base, id, key: `${kind}:${id}`, tab, kind, ...extra })

test('BRIEF 4.2 row menus: Posts / Comments / Likes, in the brief\'s order', () => {
  assert.deepEqual(menuPlan('posts', item('posts', 'post', 'p')), ['open', 'edit', 'delete', 'changeAudience'])
  assert.deepEqual(menuPlan('posts', item('posts', 'reel', 'p')), ['open', 'edit', 'delete', 'changeAudience'])
  assert.deepEqual(menuPlan('comments', item('comments', 'comment', 'c')), ['openPost', 'edit', 'delete'])
  assert.deepEqual(menuPlan('comments', item('comments', 'reply', 'c')), ['openPost', 'edit', 'delete'])
  assert.deepEqual(menuPlan('likes', item('likes', 'post', 'p')), ['open', 'unlike'])
})

test('a story: Open and Delete only, never Edit or Change who can see it', () => {
  assert.deepEqual(menuPlan('posts', item('posts', 'story', 's', { canEdit: false, canChangeAudience: false })), ['open', 'delete'])
  assert.deepEqual(menuPlan('posts', item('posts', 'story', 's')), ['open', 'delete'])
})

test('E10: a held item is not editable (and not deletable when the server says canDelete is false); a moderator-removed one cannot be deleted either', () => {
  assert.deepEqual(menuPlan('posts', item('posts', 'post', 'p', { reviewState: 'under_review', canEdit: false, canChangeAudience: false })), ['open', 'delete'])
  // ...unless the server says it cannot be deleted (canDelete: false): a held post is refused for its owner
  assert.deepEqual(menuPlan('posts', item('posts', 'post', 'p', { reviewState: 'under_review', canEdit: false, canChangeAudience: false, canDelete: false })), ['open'])
  assert.deepEqual(menuPlan('posts', item('posts', 'post', 'p', { reviewState: 'removed', canEdit: false, canChangeAudience: false })), ['open'])
  assert.deepEqual(menuPlan('comments', item('comments', 'comment', 'c', { reviewState: 'under_review', canEdit: false })), ['openPost', 'delete'])
})

test('an unavailable row has one action: Remove', () => {
  for (const tab of ['posts', 'comments', 'likes']) assert.deepEqual(menuPlan(tab, item(tab, 'post', 'x', { available: false })), ['remove'])
})

test('where a row opens', () => {
  assert.deepEqual(openTarget('posts', item('posts', 'post', 'p1')), { path: '/posts/p1' })
  assert.deepEqual(openTarget('posts', item('posts', 'reel', 'r1')), { path: '/reels/r1' })
  assert.deepEqual(openTarget('posts', item('posts', 'story', 's1')), { path: '/story/mine' })
  const comment = item('comments', 'comment', 'c1', { comment: { id: 'c1', text: 't', postId: 'p9', parentId: null }, content: { id: 'p9', kind: 'post' } })
  assert.deepEqual(openTarget('comments', comment), { path: '/post/p9/comment/c1' })           // the thread with my comment
  assert.deepEqual(openTarget('comments', comment, 'post'), { path: '/posts/p9' })              // "Open post"
  const reply = item('comments', 'reply', 'c2', { comment: { id: 'c2', text: 't', postId: 'p9', parentId: 'c1' }, content: { id: 'p9', kind: 'post' } })
  assert.deepEqual(openTarget('comments', reply), { path: '/post/p9/comment/c1' })              // a reply opens its top-level thread
  const reelComment = item('comments', 'comment', 'c3', { comment: { id: 'c3', text: 't', postId: 'r9', parentId: null }, content: { id: 'r9', kind: 'reel' } })
  assert.deepEqual(openTarget('comments', reelComment, 'post'), { path: '/reels/r9' })
  assert.deepEqual(openTarget('likes', item('likes', 'reel', 'r2')), { path: '/reels/r2' })
  const likedComment = item('likes', 'comment', 'k1', { comment: { id: 'k1', text: 't', postId: 'p3' }, content: { id: 'p3', kind: 'post' } })
  assert.deepEqual(openTarget('likes', likedComment), { path: '/posts/p3' })
  assert.equal(openTarget('likes', item('likes', 'post', 'gone', { available: false })), null)
})

test('confirm sheet, posts: the count and the Recently deleted note (BRIEF 4.3 step 3)', () => {
  const two = [item('posts', 'post', 'a'), item('posts', 'reel', 'b')]
  const p = confirmPlan('en', 'posts', two)
  assert.equal(p.title, 'Delete 2 items?')
  assert.equal(p.message, 'They move to Recently deleted for 30 days.')
  assert.equal(p.confirmLabel, 'Delete')
  assert.equal(confirmPlan('en', 'posts', [item('posts', 'post', 'a')]).title, 'Delete this item?')
})

test('confirm sheet, stories are deleted for good with no promise of Undo, and a mix says both', () => {
  const s = confirmPlan('en', 'posts', [item('posts', 'story', 's')])
  assert.equal(s.title, 'Delete this story?')
  assert.match(s.message, /deleted for good/)
  assert.doesNotMatch(s.message, /Recently deleted/)
  const mixed = confirmPlan('en', 'posts', [item('posts', 'post', 'a'), item('posts', 'story', 's')])
  assert.match(mixed.message, /Posts and reels move to Recently deleted/)
  assert.match(mixed.message, /Stories are deleted for good/)
})

test('confirm sheet, comments: replies note only when a top-level comment is picked (decision D7)', () => {
  const cs = [item('comments', 'comment', 'a'), item('comments', 'reply', 'b'), item('comments', 'comment', 'c')]
  const p = confirmPlan('en', 'comments', cs)
  assert.equal(p.title, 'Delete 3 comments?')
  assert.equal(p.message, 'Replies to them are removed too.')
  assert.equal(confirmPlan('en', 'comments', [item('comments', 'comment', 'a')]).message, 'Replies to it are removed too.')
  assert.equal(confirmPlan('en', 'comments', [item('comments', 'reply', 'b')]).message, '')
})

test('confirm sheet, likes: Unlike N items, no note', () => {
  const p = confirmPlan('en', 'likes', Array.from({ length: 12 }, (_, i) => item('likes', 'post', `l${i}`)))
  assert.equal(p.title, 'Unlike 12 items?')
  assert.equal(p.confirmLabel, 'Unlike')
  assert.equal(p.message, '')
})

test('result messages: "3 deleted" until anything is skipped, then "2 done, 1 skipped" (BRIEF 4.3 step 5)', () => {
  assert.deepEqual(resultMessage('en', 'deleted', { done: 3, skipped: 0 }), { text: '3 deleted', partial: false })
  assert.deepEqual(resultMessage('en', 'unliked', { done: 12, skipped: 0 }), { text: '12 unliked', partial: false })
  assert.deepEqual(resultMessage('en', 'deleted', { done: 2, skipped: 1 }), { text: '2 done, 1 skipped', partial: true })
  assert.deepEqual(resultMessage('en', 'deleted', { done: 0, skipped: 4 }), { text: '0 done, 4 skipped', partial: true })
})

test('the Undo toast counts the whole pending batch and names it by what is in it', () => {
  assert.equal(pendingMessage('en', [{ category: COMMENTS_CATEGORY }, { category: COMMENTS_CATEGORY }]), '2 deleted')
  assert.equal(pendingMessage('en', [{ category: LIKES_CATEGORY }]), '1 unliked')
  assert.equal(pendingMessage('en', [{ category: LIKES_CATEGORY }, { category: COMMENTS_CATEGORY }]), '2 removed')
})

test('E8: Undo after the 30-day purge says it can\'t be undone; partial restores are named', () => {
  assert.deepEqual(undoMessage('en', { done: 3, skipped: 0 }), { text: '3 restored', tone: 'ok' })
  assert.equal(undoMessage('en', { done: 2, skipped: 1 }).tone, 'warn')
  assert.match(undoMessage('en', { done: 0, skipped: 2 }).text, /Can.t be undone/)
})

test('queue ids: a comment is its id; a like carries kind and its ORIGINAL time through a closed app', () => {
  const c = item('comments', 'comment', 'c1')
  assert.equal(queueIdOf(c), 'c1')
  assert.equal(queueCategoryOf('comments'), COMMENTS_CATEGORY)
  const like = item('likes', 'comment', 'k1')
  const qid = queueIdOf(like)
  assert.deepEqual(likeRefFromQueueId(qid), { id: 'k1', kind: 'comment', likedAt: '2026-12-20T10:00:00.123Z' })
  assert.equal(queueCategoryOf('likes'), LIKES_CATEGORY)
  assert.equal(likeRefFromQueueId('nonsense'), null)
  assert.deepEqual(likeRefFromQueueId('reel|r1|'), { id: 'r1', kind: 'reel' })
})

test('tombstones map back to rows of the same tab only', () => {
  const rows = [item('likes', 'post', 'a'), item('likes', 'post', 'b')]
  const tombs = new Set([`${LIKES_CATEGORY}:${queueIdOf(rows[0])}`, `${COMMENTS_CATEGORY}:${queueIdOf(rows[1])}`])
  assert.deepEqual([...tombstoneKeys('likes', tombs, rows)], ['post:a'])
})

/* ── bulk post delete with Undo ── */
function flowHarness({ removeResult, restoreResult, removeFails = false, restoreFails = false } = {}) {
  const log = { removed: [], restored: [], noted: [], notedBack: [], deleted: [], failed: 0, undone: [], undoFailed: 0 }
  const flow = createBulkPostDelete({
    remove: async (ids) => { log.removed.push(ids); if (removeFails) throw new Error('500'); return removeResult(ids) },
    restore: async (ids) => { log.restored.push(ids); if (restoreFails) throw new Error('500'); return restoreResult(ids) },
    noteDeleted: (id) => log.noted.push(id),
    noteRestored: (id) => log.notedBack.push(id),
    onDeleted: (r, undo) => log.deleted.push({ r, undo }),
    onDeleteFailed: (_e, items) => { log.failed++; log.failedItems = items },
    onUndone: (r) => log.undone.push(r),
    onUndoFailed: () => { log.undoFailed++ },
  })
  return { flow, log }
}
const ok = (ids) => ({ done: ids.length, skipped: 0, doneIds: ids, restorableIds: ids, doneItems: [] })

test('bulk post delete: one request with exactly the selected ids; the other lists drop posts at once (not stories)', async () => {
  const { flow, log } = flowHarness({ removeResult: (ids) => ({ ...ok(ids), restorableIds: ids.filter(i => i !== 's') }) })
  const res = await flow.delete([item('posts', 'post', 'a'), item('posts', 'story', 's'), item('posts', 'reel', 'b')])
  assert.equal(res, 'deleted')
  assert.deepEqual(log.removed, [['a', 's', 'b']])
  assert.deepEqual(log.noted, ['a', 'b'])
  assert.deepEqual(log.deleted[0].r.restorableIds, ['a', 'b'])
})

test('Undo restores exactly the ids the server named, once, and puts the rows back in the other lists', async () => {
  const { flow, log } = flowHarness({ removeResult: ok, restoreResult: ok })
  await flow.delete([item('posts', 'post', 'a'), item('posts', 'post', 'b')])
  log.deleted[0].undo()
  log.deleted[0].undo()                                         // a second tap does nothing
  await new Promise(r => setImmediate(r))
  assert.deepEqual(log.restored, [['a', 'b']])
  assert.equal(log.undone.length, 1)
  assert.deepEqual(log.notedBack.sort(), ['a', 'b'])
})

test('two deletes in a row: each Undo restores only its own ids', async () => {
  const { flow, log } = flowHarness({ removeResult: ok, restoreResult: ok })
  await flow.delete([item('posts', 'post', 'a')])
  await flow.delete([item('posts', 'post', 'b')])
  log.deleted[0].undo()
  await new Promise(r => setImmediate(r))
  assert.deepEqual(log.restored, [['a']])
})

test('a skipped post is reported, and the other lists get it back (it was never deleted)', async () => {
  const { flow, log } = flowHarness({ removeResult: (ids) => ({ done: 1, skipped: 1, doneIds: [ids[0]], restorableIds: [ids[0]], doneItems: [] }) })
  await flow.delete([item('posts', 'post', 'a'), item('posts', 'post', 'b')])
  assert.equal(log.deleted[0].r.skipped, 1)
  assert.deepEqual(log.notedBack, ['b'])
})

test('a failed request puts every row back and says so; nothing half-done', async () => {
  const { flow, log } = flowHarness({ removeFails: true })
  const res = await flow.delete([item('posts', 'post', 'a'), item('posts', 'post', 'b')])
  assert.equal(res, 'failed')
  assert.equal(log.failed, 1)
  assert.deepEqual(log.failedItems.map(i => i.id), ['a', 'b'])
  assert.deepEqual(log.notedBack.sort(), ['a', 'b'])
  assert.equal(log.deleted.length, 0)
})

test('E8: Undo after the purge: the server skips them, nothing is hidden', async () => {
  const { flow, log } = flowHarness({ removeResult: ok, restoreResult: () => ({ done: 0, skipped: 2, doneIds: [], restorableIds: [], doneItems: [] }) })
  await flow.delete([item('posts', 'post', 'a'), item('posts', 'post', 'b')])
  log.deleted[0].undo()
  await new Promise(r => setImmediate(r))
  assert.deepEqual(log.undone[0], { done: 0, skipped: 2, doneIds: [], restorableIds: [], doneItems: [] })
})

test('a failed Undo is reported, not swallowed', async () => {
  const { flow, log } = flowHarness({ removeResult: ok, restoreFails: true })
  await flow.delete([item('posts', 'post', 'a')])
  log.deleted[0].undo()
  await new Promise(r => setImmediate(r))
  assert.equal(log.undoFailed, 1)
})

test('a second tap on rows already being deleted does nothing', async () => {
  let release
  const gate = new Promise(r => { release = r })
  const { flow, log } = flowHarness({ removeResult: async (ids) => { await gate; return ok(ids) } })
  const first = flow.delete([item('posts', 'post', 'a')])
  assert.equal(await flow.delete([item('posts', 'post', 'a')]), 'busy')
  release()
  await first
  assert.equal(log.removed.length, 1)
})

test('row words: caption lines for a post, the comment and its post for a comment, the fixed line for an unavailable item', () => {
  const post = item('posts', 'reel', 'p', { reviewState: 'under_review', content: { caption: 'first line\n\nsecond line\nthird', author: null } })
  const t = describeRow('en', post, 'UTC', Date.parse('2026-12-31T00:00:00Z'))
  assert.equal(t.title, 'first line second line')
  assert.deepEqual(t.meta, ['Reel', 'Public', 'Under review'])
  assert.equal(t.date, '20 Dec')
  const c = item('comments', 'comment', 'c', { comment: { id: 'c', text: 'my words' }, content: { caption: 'post caption', author: { name: 'Aso' } } })
  const ct = describeRow('en', c, 'UTC', Date.parse('2026-12-31T00:00:00Z'))
  assert.equal(ct.title, 'my words')
  assert.equal(ct.subtitle, 'Aso · post caption')
  const gone = item('likes', 'post', 'g', { available: false })
  assert.equal(describeRow('en', gone, 'UTC', Date.parse('2026-12-31T00:00:00Z')).title, 'This post is no longer available')
  assert.equal(describeRow('en', item('posts', 'post', 'y', { at: Date.parse('2025-11-02T10:00:00Z') }), 'UTC', Date.parse('2026-12-31T00:00:00Z')).date, '2 Nov 2025')
  assert.equal(firstLines('a\n\n  b  \nc', 2), 'a b')
  assert.equal(firstLines(null), '')
})
