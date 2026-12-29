// Publish runner against fakes. Run: node --test src/features/create/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRunner } from '../runner.ts'

function harness({ executors, wifiOnly = false, stored = null, accountId = 'A', network = { online: true, wifi: true } } = {}) {
  let clock = 1_000_000
  let net = { ...network }
  const subs = new Set()
  const store = new Map()
  if (stored) store.set(accountId, stored)
  const timers = []
  const events = []
  let uid = 0
  const cancelled = []
  const deps = {
    accountId,
    now: () => clock,
    rand: () => 0,
    uid: () => `job-${++uid}`,
    sleep: async () => {},
    load: a => store.get(a) ?? { jobs: {}, order: [] },
    save: (a, s) => { store.set(a, JSON.parse(JSON.stringify(s))) },
    network: { get: async () => ({ ...net }), subscribe: cb => { subs.add(cb); return () => subs.delete(cb) } },
    executors,
    onCancel: j => { cancelled.push(j.id) },
    emit: e => events.push(e),
    wifiOnly: () => wifiOnly,
    timer: (fn, ms) => { const t = { fn, at: clock + ms, dead: false }; timers.push(t); return () => { t.dead = true } },
  }
  const setNet = n => { net = { ...net, ...n }; for (const cb of subs) cb({ ...net }) }
  const tick = async ms => {
    clock += ms
    for (const t of [...timers]) if (!t.dead && t.at <= clock) { t.dead = true; t.fn() }
    await new Promise(r => setImmediate(r))
  }
  const flush = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)) }
  return { deps, store, events, setNet, tick, flush, cancelled, advance: ms => { clock += ms } }
}

const photo = (id = 'i1', bytes = 1000) => ({ id, mediaKind: 'IMAGE', uri: `file:///${id}.jpg`, bytesTotal: bytes })
const input = (extra = {}) => ({ kind: 'POST', idempotencyKey: 'flow-1', label: 'Post · 1 photo', items: [photo()], payload: { caption: 'hi' }, ...extra })

const ok = (state = 'PUBLISHED') => async ctx => {
  ctx.phase('UPLOADING')
  for (const it of ctx.job.items) ctx.item(it.id, { bytesConfirmed: it.bytesTotal, state: 'DONE' })
  return { state, targetId: 'post-1' }
}

test('happy path: DRAFT → PREPARING → UPLOADING → PROCESSING → PUBLISHED, progress ends at 100, persisted', async () => {
  const h = harness({ executors: { POST: ok() } })
  const r = createRunner(h.deps); await r.start()
  const { id, duplicate } = r.enqueue(input())
  assert.equal(duplicate, false)
  await r.idle(); await h.flush()
  const j = r.get(id)
  assert.equal(j.state, 'PUBLISHED'); assert.equal(j.targetId, 'post-1'); assert.equal(j.maxPct, 100)
  const states = h.events.filter(e => e.type === 'state').map(e => e.to)
  assert.deepEqual(states, ['PREPARING', 'UPLOADING', 'PROCESSING', 'PUBLISHED'])
  assert.equal(h.store.get('A').jobs[id].state, 'PUBLISHED')
})

test('a finished-but-held post lands in MODERATION_PENDING, not PUBLISHED (fail closed)', async () => {
  const h = harness({ executors: { POST: ok('MODERATION_PENDING') } })
  const r = createRunner(h.deps); await r.start()
  const { id } = r.enqueue(input()); await r.idle(); await h.flush()
  assert.equal(r.get(id).state, 'MODERATION_PENDING')
})

test('double Share tap: one job, the executor runs once', async () => {
  let runs = 0
  const h = harness({ executors: { POST: async ctx => { runs++; return ok()(ctx) } } })
  const r = createRunner(h.deps); await r.start()
  const a = r.enqueue(input()); const b = r.enqueue(input())
  assert.equal(b.duplicate, true); assert.equal(b.id, a.id)
  await r.idle(); await h.flush()
  assert.equal(runs, 1); assert.equal(r.getState().order.length, 1)
})

test('network lost mid-upload → PAUSED("Waiting for network") at UPLOADING; back online → resumes and finishes; bar never shrinks', async () => {
  let call = 0
  const pcts = []
  const h = harness({
    executors: {
      POST: async ctx => {
        call++
        ctx.phase('UPLOADING')
        if (call === 1) {
          ctx.item('i1', { bytesConfirmed: 600 })
          await new Promise((_, rej) => ctx.signal.addEventListener('abort', () => rej(Object.assign(new Error('Aborted'), { name: 'AbortError' }))))
        }
        ctx.item('i1', { bytesConfirmed: 1000, state: 'DONE' })
        return { state: 'PUBLISHED', targetId: 'p' }
      },
    },
  })
  const r = createRunner(h.deps); await r.start()
  r.subscribe(() => { const j = r.getState().jobs['job-1']; if (j) pcts.push(j.maxPct) })
  const { id } = r.enqueue(input()); await h.flush()
  assert.equal(r.get(id).state, 'UPLOADING')
  h.setNet({ online: false }); await h.flush()
  assert.equal(r.get(id).state, 'PAUSED'); assert.equal(r.get(id).pausedReason, 'NETWORK'); assert.equal(r.get(id).resumeState, 'UPLOADING')
  const frozen = r.get(id).maxPct
  assert.ok(frozen >= 5 + 15 + Math.round(65 * 0.6) - 1)
  h.setNet({ online: true }); await r.idle(); await h.flush()
  assert.equal(r.get(id).state, 'PUBLISHED'); assert.equal(call, 2)
  for (let i = 1; i < pcts.length; i++) assert.ok(pcts[i] >= pcts[i - 1], `monotonic at ${i}`)
})

test('offline at start: the job waits (PAUSED NETWORK) and no executor runs until the network is back', async () => {
  let runs = 0
  const h = harness({ network: { online: false, wifi: false }, executors: { POST: async c => { runs++; return ok()(c) } } })
  const r = createRunner(h.deps); await r.start()
  const { id } = r.enqueue(input()); await h.flush()
  assert.equal(runs, 0); assert.equal(r.get(id).state, 'PAUSED'); assert.equal(r.get(id).pausedReason, 'NETWORK')
  h.setNet({ online: true, wifi: true }); await r.idle(); await h.flush()
  assert.equal(runs, 1); assert.equal(r.get(id).state, 'PUBLISHED')
})

test('Wi-Fi only: on mobile data the job pauses with that reason, and runs when Wi-Fi returns', async () => {
  let runs = 0
  const h = harness({ wifiOnly: true, network: { online: true, wifi: false }, executors: { POST: async c => { runs++; return ok()(c) } } })
  const r = createRunner(h.deps); await r.start()
  const { id } = r.enqueue(input()); await h.flush()
  assert.equal(r.get(id).pausedReason, 'WIFI_ONLY'); assert.equal(runs, 0)
  h.setNet({ wifi: true }); await r.idle(); await h.flush()
  assert.equal(r.get(id).state, 'PUBLISHED')
})

test('transient server errors back off with jitter, then FAILED_RETRYABLE after the attempt cap; Retry resets and succeeds', async () => {
  let fail = true
  let runs = 0
  const h = harness({
    executors: { POST: async ctx => { runs++; if (fail) throw Object.assign(new Error('busy'), { status: 503 }); return ok()(ctx) } },
  })
  const r = createRunner(h.deps); await r.start()
  const { id } = r.enqueue(input()); await h.flush()
  assert.equal(r.get(id).attempts, 1); assert.ok(r.get(id).nextRetryAt > 1_000_000, 'a delayed retry is scheduled')
  for (let i = 0; i < 6 && r.get(id).state !== 'FAILED_RETRYABLE'; i++) { await h.tick(70_000); await h.flush() }
  assert.equal(r.get(id).state, 'FAILED_RETRYABLE'); assert.equal(r.get(id).attempts, 5); assert.equal(runs, 5)
  assert.equal(r.get(id).failCode, 'SERVER_BUSY')
  fail = false
  r.retry(id); await r.idle(); await h.flush()
  assert.equal(r.get(id).state, 'PUBLISHED')
})

test('non-retryable failures go to FAILED_FINAL with the right code, and Fix reopens a draft', async () => {
  const h = harness({ executors: { POST: async () => { throw Object.assign(new Error('x'), { status: 413, code: 'VIDEO_TOO_LARGE' }) } } })
  const r = createRunner(h.deps); await r.start()
  const { id } = r.enqueue(input()); await h.flush()
  assert.equal(r.get(id).state, 'FAILED_FINAL'); assert.equal(r.get(id).failCode, 'VIDEO_TOO_LARGE')
  const reopened = r.reopen(id)
  assert.equal(reopened.state, 'DRAFT'); assert.equal(reopened.failCode, null)
})

test('moderation rejection → REJECTED with a neutral code; it can never become PUBLISHED', async () => {
  const h = harness({ executors: { POST: async () => { throw Object.assign(new Error('x'), { status: 400, code: 'MEDIA_NSFW_BLOCKED' }) } } })
  const r = createRunner(h.deps); await r.start()
  const { id } = r.enqueue(input()); await h.flush()
  assert.equal(r.get(id).state, 'REJECTED'); assert.equal(r.get(id).rejectionCode, 'MEDIA_NSFW_BLOCKED')
  r.dismiss(id); assert.equal(r.get(id), undefined)
})

test('cancel aborts the running executor, tells the server, and removes the job', async () => {
  let sawAbort = false
  const h = harness({
    executors: { POST: async ctx => { ctx.phase('UPLOADING'); await new Promise((_, rej) => ctx.signal.addEventListener('abort', () => { sawAbort = true; rej(Object.assign(new Error('Aborted'), { name: 'AbortError' })) })) } },
  })
  const r = createRunner(h.deps); await r.start()
  const { id } = r.enqueue(input()); await h.flush()
  r.cancel(id); await h.flush()
  assert.equal(sawAbort, true); assert.deepEqual(h.cancelled, [id]); assert.equal(r.get(id), undefined)
})

test('user pause stops the transfer and Resume re-enters the same phase', async () => {
  let call = 0
  const h = harness({
    executors: { POST: async ctx => { call++; ctx.phase('UPLOADING'); if (call === 1) await new Promise((_, rej) => ctx.signal.addEventListener('abort', () => rej(Object.assign(new Error('Aborted'), { name: 'AbortError' })))); return ok()(ctx) } },
  })
  const r = createRunner(h.deps); await r.start()
  const { id } = r.enqueue(input()); await h.flush()
  r.pause(id); await h.flush()
  assert.equal(r.get(id).state, 'PAUSED'); assert.equal(r.get(id).pausedReason, 'USER'); assert.equal(r.get(id).resumeState, 'UPLOADING')
  r.resume(id); await r.idle(); await h.flush()
  assert.equal(r.get(id).state, 'PUBLISHED'); assert.equal(call, 2)
})

test('after an app kill the persisted job resumes by itself; another account’s job never runs', async () => {
  const mkJob = (id, accountId, state) => ({
    id, accountId, kind: 'POST', state, idempotencyKey: `k-${id}`, createdAt: 1, updatedAt: 1, label: 'Post',
    items: [{ id: 'i1', position: 0, mediaKind: 'IMAGE', uri: 'file:///a.jpg', bytesTotal: 1000, bytesConfirmed: 400, state: 'UPLOADING' }],
    payload: {}, maxPct: 46, attempts: 0,
  })
  const stored = { jobs: { a: mkJob('a', 'A', 'UPLOADING'), b: mkJob('b', 'B', 'UPLOADING') }, order: ['a', 'b'] }
  const ran = []
  const h = harness({ stored, executors: { POST: async ctx => { ran.push(ctx.job.id); return ok()(ctx) } } })
  const r = createRunner(h.deps); await r.start(); await r.idle(); await h.flush()
  assert.deepEqual(ran, ['a'])
  assert.equal(r.get('a').state, 'PUBLISHED')
  assert.equal(r.get('a').maxPct, 100)
  assert.equal(r.get('b'), undefined, 'the other account’s job is not in this runner at all')
})

test('a kind with no executor fails final instead of hanging; an unknown kind is refused at enqueue', async () => {
  const h = harness({ executors: {} })
  const r = createRunner(h.deps); await r.start()
  const { id } = r.enqueue(input()); await h.flush()
  assert.equal(r.get(id).state, 'FAILED_FINAL'); assert.equal(r.get(id).failCode, 'NO_EXECUTOR')
  assert.throws(() => r.enqueue(input({ kind: 'NOPE', idempotencyKey: 'x' })))
})

test('jobs run one at a time, in the order they were shared', async () => {
  const order = []
  let active = 0, peak = 0
  const h = harness({
    executors: { POST: async ctx => { active++; peak = Math.max(peak, active); order.push(ctx.job.idempotencyKey); await new Promise(r => setImmediate(r)); active--; return ok()(ctx) } },
  })
  const r = createRunner(h.deps); await r.start()
  r.enqueue(input({ idempotencyKey: 'a' })); r.enqueue(input({ idempotencyKey: 'b' })); r.enqueue(input({ idempotencyKey: 'c' }))
  await r.idle(); await h.flush(); await r.idle(); await h.flush()
  assert.deepEqual(order, ['a', 'b', 'c']); assert.equal(peak, 1)
})
