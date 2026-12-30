/* The deferred commit in bulk: one request per category, 10 s to undo, nothing sent while Undo is possible.
   Run: npm run test:activitymanage */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRemovalQueue } from '../removalQueue.ts'

function harness({ failCategory = null, outcome = { done: 2, skipped: 1 }, stored = null } = {}) {
  const sent = []
  const timers = []
  let saved = stored
  const q = createRemovalQueue({
    send: async () => { throw new Error('single sends are not used here') },
    sendBatch: async (category, rows) => {
      sent.push({ category, ids: rows.map(r => r.id), hasRow: rows.some(r => 'row' in r && r.row !== undefined) })
      if (category === failCategory) throw new Error('500')
      return outcome
    },
    windowMs: 10_000,
    store: { load: () => saved, save: (items) => { saved = items } },
    setTimer: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t },
    clearTimer: (t) => { t.live = false },
  })
  const fire = async () => { for (const t of timers.filter(x => x.live)) { t.live = false; t.fn() } await new Promise(r => setImmediate(r)) }
  const events = []
  q.subscribe(e => events.push(e))
  return { q, sent, timers, fire, events, saved: () => saved }
}

test('the window is 10 seconds and nothing is sent while Undo is possible', async () => {
  const h = harness()
  h.q.remove('manage.comments', 'c1', { id: 'c1' })
  assert.equal(h.timers[0].ms, 10_000)
  assert.deepEqual(h.sent, [])
  assert.equal(h.q.isRemoved('manage.comments', 'c1'), true)
})

test('100 removals are ONE request per category, with exactly the ids removed', async () => {
  const h = harness()
  for (let i = 0; i < 100; i++) h.q.remove('manage.likes', `post|p${i}|1000`, { id: `p${i}` })
  h.q.remove('manage.comments', 'c1')
  h.q.remove('manage.comments', 'c2')
  await h.fire()
  assert.equal(h.sent.length, 2)
  const likes = h.sent.find(s => s.category === 'manage.likes')
  assert.equal(likes.ids.length, 100)
  assert.deepEqual(h.sent.find(s => s.category === 'manage.comments').ids, ['c1', 'c2'])
  assert.equal(h.sent.some(s => s.hasRow), false)                  // the rows (captions) themselves never go to the sender
})

test('Undo inside the window cancels the whole batch: nothing was ever sent, rows come back', async () => {
  const h = harness()
  h.q.remove('manage.comments', 'c1', { id: 'c1' })
  h.q.remove('manage.likes', 'post|p1|1', { id: 'p1' })
  const back = h.q.undo()
  assert.equal(back.length, 2)
  await h.fire()
  assert.deepEqual(h.sent, [])
  assert.equal(h.q.isRemoved('manage.comments', 'c1'), false)
  assert.equal(h.events.at(-1).type, 'undone')
})

test('the result of a group (done, skipped) comes back on the committed event, for "2 done, 1 skipped"', async () => {
  const h = harness()
  h.q.remove('manage.comments', 'c1'); h.q.remove('manage.comments', 'c2'); h.q.remove('manage.comments', 'c3')
  await h.fire()
  const committed = h.events.find(e => e.type === 'committed')
  assert.deepEqual(committed.outcome, { done: 2, skipped: 1 })
  assert.equal(committed.items.length, 3)
})

test('a failed request brings its rows back (not another category\'s) and says so', async () => {
  const h = harness({ failCategory: 'manage.likes' })
  h.q.remove('manage.likes', 'post|p1|1', { id: 'p1' })
  h.q.remove('manage.comments', 'c1', { id: 'c1' })
  await h.fire()
  const failed = h.events.find(e => e.type === 'failed')
  assert.deepEqual(failed.items.map(i => i.category), ['manage.likes'])
  assert.equal(h.q.isRemoved('manage.likes', 'post|p1|1'), false)   // no longer hidden
  assert.equal(h.q.isRemoved('manage.comments', 'c1'), true)
})

test('E7: a batch left behind by a closed app is sent on the next start, as one request', async () => {
  const h = harness({ stored: [
    { key: 'manage.comments:c1', category: 'manage.comments', id: 'c1' },
    { key: 'manage.comments:c2', category: 'manage.comments', id: 'c2' },
  ] })
  await h.q.resume()
  assert.deepEqual(h.sent.map(s => s.ids), [['c1', 'c2']])
  assert.deepEqual(h.saved(), [])                                  // stored once, cleared once
})

test('leaving the screen sends the batch now, once', async () => {
  const h = harness()
  h.q.remove('manage.comments', 'c1')
  await h.q.flush()
  await h.q.flush()
  assert.equal(h.sent.length, 1)
})

test('a row removed twice is sent once; a late page cannot bring it back (tombstone)', async () => {
  const h = harness()
  h.q.remove('manage.comments', 'c1'); h.q.remove('manage.comments', 'c1')
  assert.equal(h.q.pending().length, 1)
  assert.equal(h.q.tombstones().has('manage.comments:c1'), true)
})

test('without sendBatch the older lists still send one request per row (the old Activity pages are untouched)', async () => {
  const sent = []
  const timers = []
  const q = createRemovalQueue({
    send: async (c, id) => { sent.push(`${c}:${id}`) },
    setTimer: (fn) => { const t = { fn, live: true }; timers.push(t); return t },
    clearTimer: (t) => { t.live = false },
  })
  q.remove('likes', 'a'); q.remove('likes', 'b')
  for (const t of timers.filter(x => x.live)) t.fn()
  await new Promise(r => setImmediate(r))
  assert.deepEqual(sent, ['likes:a', 'likes:b'])
})
