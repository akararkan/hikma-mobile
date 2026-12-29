import test from 'node:test'
import assert from 'node:assert/strict'
import { harness, rawPolicy, makeKv, NOW, H, D, ID } from './helpers.mjs'
import { STATE_KEY } from '../stateStore.ts'
import { FORCE_WAIT_MS, LAUNCH_GRACE_MS } from '../engine.ts'

const soft = async (h) => { await h.engine.start(); return h.engine.launch() }

test('soft: a newer recommended version opens the sheet once the store confirms it, and counts as shown', async () => {
  const h = harness()
  await h.engine.start()
  assert.equal(h.engine.getUi().mode, 'none')                    // nothing cached yet
  const ui = await h.engine.launch()
  assert.equal(ui.mode, 'soft')
  assert.equal(ui.decision.target, '2.0.0')
  assert.equal(h.state().lastSoftAt, NOW)                         // afterSoftShown the moment it appeared
})

test('Later waits 1 day, then 3, then 7, and a new target version starts again at 1 day', async () => {
  const h = harness()
  await soft(h)
  const gaps = []
  for (let i = 0; i < 4; i++) {
    const before = h.now()
    h.engine.later()
    assert.equal(h.engine.getUi().mode, 'none')
    gaps.push(h.state().snoozeUntil - before)
    h.advance(h.state().snoozeUntil - h.now() - 1)               // one ms before the snooze ends: still quiet
    assert.equal((await h.engine.foreground()).mode, 'none')
    h.advance(1)
    await h.engine.foreground()
    h.advance(0)
    h.engine.evaluate()
    assert.equal(h.engine.getUi().mode, 'soft', `round ${i}`)
  }
  assert.deepEqual(gaps, [D, 3 * D, 7 * D, 7 * D])
  h.engine.later()
  h.server.policy = rawPolicy({ latest: '2.1.0', recommended: '2.1.0' })
  h.advance(13 * H)                                               // past the 12 hour cooldown
  await h.engine.check('manual')
  assert.equal(h.engine.getUi().mode, 'soft')                     // a new version: not snoozed
  h.engine.later()
  assert.equal(h.state().snoozeCount, 1)                          // the count started again
})

test('cooldown: closing the app instead of tapping Later still keeps the sheet away for 12 hours', async () => {
  const h = harness()
  await soft(h)
  const h2 = h.restart()                                          // the app was killed with the sheet open
  h2.advance(H)
  await h2.engine.start()
  assert.equal(h2.engine.getUi().mode, 'none')
  h2.advance(11 * H + 1)
  await h2.engine.start()
  assert.equal(h2.engine.getUi().mode, 'soft')
})

test('an open sheet stays open under its own cooldown and closes only on Later, an update, or a force', async () => {
  const h = harness()
  await soft(h)
  h.engine.evaluate(); h.engine.evaluate()
  assert.equal(h.engine.getUi().mode, 'soft')                    // the 12 hour cooldown did not pull it away
  h.env.installed = '2.0.0'                                      // the person updated and came back
  h.engine.evaluate()
  assert.equal(h.engine.getUi().mode, 'none')
})

test('clock tricks: a snooze far in the future and a "last shown" in the future are ignored', async () => {
  const kv = makeKv()
  kv.set(STATE_KEY, JSON.stringify({ snoozedVersion: '2.0.0', snoozeUntil: NOW + 30 * D, snoozeCount: 3, skippedVersion: null, lastSoftAt: NOW + 5 * D }))
  const h = harness({ kv })
  assert.equal((await soft(h)).mode, 'soft')
})

test('nudge: no sheet, a Settings row; Skip hides it for that version only', async () => {
  const h = harness({ policy: rawPolicy({ recommended: null }) })
  const ui = await soft(h)
  assert.equal(ui.mode, 'none')
  assert.equal(ui.nudge.level, 'nudge')
  assert.equal(ui.nudge.canSkip, true)
  h.engine.skip(ui.nudge)
  assert.equal(h.engine.getUi().nudge, null)
  h.server.policy = rawPolicy({ recommended: null, latest: '2.1.0' })
  await h.engine.check('manual')
  assert.equal(h.engine.getUi().nudge.target, '2.1.0')           // a new version comes back
})

test('Skip is refused for soft and force decisions', async () => {
  const h = harness()
  const ui = await soft(h)
  h.engine.skip(ui.decision)
  assert.equal(h.state().skippedVersion, null)
})

test('Later on the Settings card snoozes the row', async () => {
  const h = harness({ policy: rawPolicy({ recommended: null }) })
  const ui = await soft(h)
  h.engine.laterFor(ui.nudge)
  assert.equal(h.engine.getUi().nudge, null)
  h.advance(D + 1)
  h.engine.evaluate()
  assert.notEqual(h.engine.getUi().nudge, null)
})

test('busy: soft waits and shows when the action ends; reels and the feed are not a reason (nothing to register)', async () => {
  const h = harness()
  h.env.busy = true
  const ui = await soft(h)
  assert.equal(ui.mode, 'none')
  assert.equal(h.state(), null)                                  // not "shown": the cooldown has not started
  h.env.busy = false
  h.engine.evaluate()
  assert.equal(h.engine.getUi().mode, 'soft')
})

test('the first 60 seconds after launch hold a soft sheet back, and a timer shows it after', async () => {
  const h = harness({ launchedAt: NOW })
  assert.equal((await soft(h)).mode, 'none')
  h.advance(LAUNCH_GRACE_MS)
  assert.equal(h.engine.getUi().mode, 'soft')
})

test('force ignores the first 60 seconds, the rollout and Later', async () => {
  const h = harness({ launchedAt: NOW, policy: rawPolicy({ minSupported: '1.5.0', rolloutPercent: 0 }) })
  const ui = await soft(h)
  assert.equal(ui.mode, 'force')
  assert.equal(ui.decision.reason, 'below_min')
  assert.equal(h.env.drafts, 1)                                  // drafts are saved before the screen covers them
})

test('force while busy waits at most 5 minutes, saves drafts, then shows', async () => {
  const h = harness({ policy: rawPolicy({ minSupported: '1.5.0' }) })
  h.env.busy = true
  assert.equal((await soft(h)).mode, 'none')
  h.advance(FORCE_WAIT_MS - 1000)
  assert.equal(h.engine.getUi().mode, 'none')
  assert.equal(h.env.drafts, 0)
  h.advance(1000)
  assert.equal(h.engine.getUi().mode, 'force')
  assert.equal(h.env.drafts, 1)
  h.env.busy = false; h.engine.evaluate()
  assert.equal(h.env.drafts, 1)                                  // saved once
})

test('force while busy shows at once when the action ends before the limit', async () => {
  const h = harness({ policy: rawPolicy({ minSupported: '1.5.0' }) })
  h.env.busy = true
  await soft(h)
  h.advance(60_000)
  h.env.busy = false
  h.engine.evaluate()
  assert.equal(h.engine.getUi().mode, 'force')
})

test('development builds never prompt, and never ask the server', async () => {
  const h = harness({ dev: true, policy: rawPolicy({ minSupported: '1.5.0' }) })
  const ui = await soft(h)
  assert.equal(ui.mode, 'none')
  assert.equal(h.server.calls.length, 0)
  assert.deepEqual(await h.engine.manualCheck(), { kind: 'latest' })
})

test('store state: missing hides soft and the nudge; force explains without an Update button; unknown keeps force with Update', async () => {
  const h = harness()
  h.env.store = 'missing'
  assert.equal((await soft(h)).mode, 'none')
  const f = harness({ policy: rawPolicy({ minSupported: '1.5.0' }) })
  f.env.store = 'missing'
  const fu = await soft(f)
  assert.equal(fu.mode, 'force'); assert.equal(fu.decision.reason, 'store_not_ready'); assert.equal(fu.decision.canUpdate, false)
  const u = harness({ policy: rawPolicy({ minSupported: '1.5.0' }) })
  u.env.store = 'unknown'
  const uu = await soft(u)
  assert.equal(uu.mode, 'force'); assert.equal(uu.decision.canUpdate, true)
  const q = harness(); q.env.store = 'unknown'
  assert.equal((await soft(q)).mode, 'none')                     // soft stays hidden while the store is unsure
})

test('a phone that is too old gets the explanation with no Update button when forced, and nothing when soft', async () => {
  const f = harness({ os: '7', policy: rawPolicy({ minSupported: '1.5.0', minOs: '8.0' }) })
  const ui = await soft(f)
  assert.equal(ui.decision.reason, 'os_unsupported'); assert.equal(ui.decision.canUpdate, false)
  const s = harness({ os: '7', policy: rawPolicy({ minOs: '8.0' }) })
  assert.equal((await soft(s)).mode, 'none')
})

test('no way to open a store (no Apple id yet): soft and the nudge stay quiet; force still shows, flagged', async () => {
  const s = harness({ canOpenStore: false })
  assert.equal((await soft(s)).mode, 'none')
  const f = harness({ canOpenStore: false, policy: rawPolicy({ minSupported: '1.5.0' }) })
  const ui = await soft(f)
  assert.equal(ui.mode, 'force'); assert.equal(ui.canOpenStore, false)
})

test('fail open: a failed fetch with nothing cached never prompts; a cached force policy still forces offline', async () => {
  const a = harness(); a.server.mode = 'fail'
  assert.equal((await soft(a)).mode, 'none')
  const b = harness({ policy: rawPolicy({ minSupported: '1.5.0' }) })
  await soft(b)
  assert.equal(b.engine.getUi().mode, 'force')
  const b2 = b.restart(); b2.server.mode = 'fail'                 // killed, relaunched with no network
  assert.equal((await b2.engine.start()).mode, 'force')           // from the cache, no network needed
  assert.equal((await b2.engine.launch()).mode, 'force')
})

test('an invalid policy is ignored and the last good one stays', async () => {
  const h = harness()
  await soft(h)
  h.engine.later()
  h.server.policy = { ...rawPolicy(), minSupported: '9.9.9' }     // min above latest
  h.advance(2 * D)
  await h.engine.check('manual')
  assert.equal(h.engine.getUi().policy.latest, '2.0.0')
  assert.equal(h.engine.getUi().policy.minSupported, '1.0.0')
})

test('HTTP 426 runs the check at once and forces; the server text is never needed', async () => {
  const h = harness({ policy: rawPolicy({ recommended: null, minSupported: '1.5.0' }) })
  await h.engine.start()
  const ui = await h.engine.onUpgradeRequired('1.5.0')
  assert.equal(ui.mode, 'force')
  assert.equal(h.server.calls.length, 1)                          // asked right away, no 1 hour gap
})

test('HTTP 426 with an unreachable or disagreeing policy still forces from its own minimum (memory only)', async () => {
  const h = harness({ policy: null }); h.server.mode = 'fail'
  assert.equal((await h.engine.onUpgradeRequired('1.5.0')).mode, 'force')
  const g = harness({ policy: rawPolicy({ minSupported: '1.0.0' }) })
  assert.equal((await g.engine.onUpgradeRequired('1.4.0')).mode, 'force')
  const none = harness({ policy: null }); none.server.mode = 'fail'
  assert.equal((await none.engine.onUpgradeRequired('0.5.0')).mode, 'none')   // the installed version is already above it
  const junk = harness({ policy: null }); junk.server.mode = 'fail'
  assert.equal((await junk.engine.onUpgradeRequired('2.0.0-beta')).mode, 'none')
  assert.equal((await junk.engine.onUpgradeRequired(null)).mode, 'none')
})

test('manual check: up to date, found, found while snoozed and skipped, failed', async () => {
  const up = harness({ installed: '2.0.0' })
  assert.deepEqual(await up.engine.manualCheck(), { kind: 'latest' })
  const h = harness()
  await soft(h)
  h.engine.later()                                                // snoozed for a day
  const r = await h.engine.manualCheck()
  assert.equal(r.kind, 'found'); assert.equal(r.decision.target, '2.0.0')
  const nudge = harness({ policy: rawPolicy({ recommended: null }) })
  const ui = await soft(nudge)
  nudge.engine.skip(ui.nudge)
  assert.equal((await nudge.engine.manualCheck()).kind, 'found')  // skipped, but the person asked
  const out = harness({ policy: rawPolicy({ rolloutPercent: 0 }) })
  await soft(out)
  assert.equal(out.engine.getUi().mode, 'none')                   // outside the rollout: not told
  assert.equal((await out.engine.manualCheck()).kind, 'found')    // asked: told
  const bad = harness(); bad.server.mode = 'fail'
  assert.deepEqual(await bad.engine.manualCheck(), { kind: 'failed' })
})

test('manual check never waits for the 1 hour gap, and a forced policy found by it shows the force screen', async () => {
  const h = harness({ policy: rawPolicy({ recommended: null }) })
  await soft(h)
  h.server.policy = rawPolicy({ minSupported: '1.5.0' })
  h.advance(60_000)
  const r = await h.engine.manualCheck()
  assert.equal(r.kind, 'found'); assert.equal(r.decision.level, 'force')
  assert.equal(h.engine.getUi().mode, 'force')
  h.server.policy = rawPolicy({ minSupported: '1.0.0', latest: '1.0.0', recommended: null })   // "Check again" after the policy was fixed
  assert.deepEqual(await h.engine.manualCheck(), { kind: 'latest' })
  assert.equal(h.engine.getUi().mode, 'none')
})

test('E11: the release was rolled back (latest lowered): nobody is asked to downgrade', async () => {
  const h = harness({ installed: '2.1.0' })
  assert.equal((await soft(h)).mode, 'none')
})

test('the install id decides the rollout on the device: no id means only 100% hears about an update', async () => {
  const half = harness({ installId: null, policy: rawPolicy({ rolloutPercent: 50 }) })
  assert.equal((await soft(half)).mode, 'none')
  const all = harness({ installId: null, policy: rawPolicy({ rolloutPercent: 100 }) })
  assert.equal((await soft(all)).mode, 'soft')
  assert.ok(ID.length === 22)
})

test('iOS lookup state is asked once per check, not on every evaluation', async () => {
  const h = harness({ platform: 'ios', policy: rawPolicy({ platform: 'ios' }) })
  await soft(h)
  const calls = h.env.storeCalls
  h.engine.evaluate(); h.engine.evaluate()
  assert.equal(h.env.storeCalls, calls)
})

test('a user of 2.0.0 who is forced then updates: the screen is gone on the next evaluation', async () => {
  const h = harness({ policy: rawPolicy({ minSupported: '1.5.0' }) })
  await soft(h)
  assert.equal(h.engine.getUi().mode, 'force')
  h.env.installed = '2.0.0'
  h.engine.evaluate()
  assert.equal(h.engine.getUi().mode, 'none')
})
