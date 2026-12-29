/* The deferred-commit undo (brief §10.2, §22.1 "Pending removal queue"). Run: npm run test:activity */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRemovalQueue } from '../removalQueue.ts'

function harness({ fail = new Set(), stored = null } = {}) {
  const sent = []
  const timers = []
  let saved = stored
  const q = createRemovalQueue({
    send: async (category, id) => { sent.push(`${category}:${id}`); if (fail.has(id)) throw new Error('500') },
    store: { load: () => saved, save: (items) => { saved = items } },
    setTimer: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t },
    clearTimer: (t) => { t.live = false },
  })
  const fire = async () => { for (const t of timers.filter(x => x.live)) { t.live = false; t.fn() } await new Promise(r => setImmediate(r)) }
  const events = []
  q.subscribe(e => events.push(e.type + ':' + e.items.map(i => i.id).join(',')))
  return { q, sent, timers, fire, events, saved: () => saved }
}

test('remove hides at once and sends nothing until the window closes', async () => {
  const h = harness()
  h.q.remove('likes', 'a', { id: 'a' })
  assert.equal(h.q.isRemoved('likes', 'a'), true)
  assert.deepEqual(h.sent, [])
  assert.equal(h.timers[0].ms, 6000)
  await h.fire()
  assert.deepEqual(h.sent, ['likes:a'])
  assert.deepEqual(h.events, ['pending:a', 'committed:a'])
})

test('undo inside the window cancels the batch: nothing sent, rows back', async () => {
  const h = harness()
  h.q.remove('likes', 'a'); h.q.remove('likes', 'b')
  const back = h.q.undo()
  assert.deepEqual(back.map(p => p.id), ['a', 'b'])
  await h.fire()
  assert.deepEqual(h.sent, [])
  assert.equal(h.q.isRemoved('likes', 'a'), false)
  assert.deepEqual(h.saved(), [])
})

test('several removals share one batch and each restarts the timer', async () => {
  const h = harness()
  h.q.remove('reels', '1'); h.q.remove('reels', '2'); h.q.remove('reels', '3')
  assert.equal(h.timers.filter(t => t.live).length, 1, 'one live timer')
  assert.equal(h.q.pending().length, 3)
  await h.fire()
  assert.deepEqual(h.sent.sort(), ['reels:1', 'reels:2', 'reels:3'])
})

test('a double tap on remove sends one delete', async () => {
  const h = harness()
  h.q.remove('likes', 'a'); h.q.remove('likes', 'a')
  await h.fire()
  assert.deepEqual(h.sent, ['likes:a'])
})

test('a failed delete brings the row back (tombstone dropped) and is reported', async () => {
  const h = harness({ fail: new Set(['b']) })
  h.q.remove('likes', 'a'); h.q.remove('likes', 'b')
  await h.fire()
  assert.equal(h.q.isRemoved('likes', 'a'), true)
  assert.equal(h.q.isRemoved('likes', 'b'), false)
  assert.ok(h.events.includes('failed:b'))
})

test('the batch is saved to storage without the row content, and a closed app is resumed on the next start', async () => {
  const h = harness()
  h.q.remove('searches', 's1', { term: 'private words' })
  assert.deepEqual(h.saved(), [{ key: 'searches:s1', category: 'searches', id: 's1' }])
  // "app closed" — a new queue over the same storage
  const h2 = harness({ stored: h.saved() })
  await h2.q.resume()
  assert.deepEqual(h2.sent, ['searches:s1'])
  assert.deepEqual(h2.saved(), [])
})

test('flush sends at once (leaving the screen / sign-out)', async () => {
  const h = harness()
  h.q.remove('posts', 'p')
  await h.q.flush()
  assert.deepEqual(h.sent, ['posts:p'])
  assert.equal(h.timers.filter(t => t.live).length, 0)
})

test('now() is for confirmed, non-undoable deletes: sent at once, tombstoned, restored on failure', async () => {
  const h = harness({ fail: new Set(['bad']) })
  assert.equal(await h.q.now('comments', 'c1'), true)
  assert.equal(h.q.isRemoved('comments', 'c1'), true)
  assert.equal(await h.q.now('comments', 'bad'), false)
  assert.equal(h.q.isRemoved('comments', 'bad'), false)
})
