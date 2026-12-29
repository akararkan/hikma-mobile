// Story playback rules. Run: node --test src/features/stories/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  STILL_MS, VIDEO_MAX_MS, VIDEO_FALLBACK_MS, HOLD_MS, RESTART_AFTER_MS,
  clampVideoMs, frameDurationMs, isFrozen, remainingMs, isHold, stepProgress,
  resolveTap, isHeartBand, advance, retreat, firstUnseenIndex, allSeen, countsAsSeen, liveFrames,
  createBatcher, isolateHandle, barLabel,
} from '../storyPlayback.ts'

const frames = (n) => Array.from({ length: n }, (_, i) => ({ storyId: `s${i}` }))

/* ----------------------------------------------------------- durations */

test('stills and text hold five seconds, video uses its own length, capped at a minute', () => {
  assert.equal(frameDurationMs({ storyType: 'IMAGE' }), STILL_MS)
  assert.equal(frameDurationMs({ storyType: 'TEXT' }), STILL_MS)
  assert.equal(frameDurationMs({ storyType: 'VIDEO' }, 12000), 12000)
  assert.equal(frameDurationMs({ storyType: 'VIDEO' }, 600000), VIDEO_MAX_MS)
  assert.equal(frameDurationMs({ storyType: 'VIDEO' }, null), VIDEO_FALLBACK_MS)
  assert.equal(clampVideoMs(20), 20000)
  assert.equal(clampVideoMs(0), VIDEO_FALLBACK_MS)
  assert.equal(clampVideoMs(NaN), VIDEO_FALLBACK_MS)
})

/* ----------------------------------------------------------- the clock */

test('every gate freezes the bar; none of them resets it', () => {
  for (const g of ['dragging', 'holding', 'sheet', 'reply', 'background', 'screenReader', 'buffering', 'inactive', 'empty']) {
    assert.equal(isFrozen({ [g]: true }), true, g)
  }
  assert.equal(isFrozen({}), false)
  let p = 0.4
  p = stepProgress(p, 1000, 5000, { buffering: true })
  assert.equal(p, 0.4)
  p = stepProgress(p, 1000, 5000, {})
  assert.ok(Math.abs(p - 0.6) < 1e-9)
})

test('buffering pauses the bar and it never advances while buffering', () => {
  let p = 0
  p = stepProgress(p, 2000, 5000, {})            // 40%
  for (let i = 0; i < 20; i++) p = stepProgress(p, 1000, 5000, { buffering: true })
  assert.ok(Math.abs(p - 0.4) < 1e-9)            // 20 s of buffering moved nothing
  p = stepProgress(p, 3000, 5000, {})            // resumes from where it stopped
  assert.equal(p, 1)
})

test('hold-to-pause: a touch under the threshold is a tap, at it is a hold', () => {
  assert.equal(isHold(HOLD_MS - 1), false)
  assert.equal(isHold(HOLD_MS), true)
  let p = stepProgress(0, 1000, 5000, {})
  p = stepProgress(p, 4000, 5000, { holding: true })   // finger held for 4 s
  assert.ok(Math.abs(p - 0.2) < 1e-9)
  p = stepProgress(p, 1000, 5000, {})                  // released: keeps going
  assert.ok(Math.abs(p - 0.4) < 1e-9)
})

test('remaining time resumes the bar, with a floor so a finished bar still fires', () => {
  assert.equal(remainingMs(5000, 0), 5000)
  assert.equal(remainingMs(5000, 0.5), 2500)
  assert.equal(remainingMs(5000, 1), 120)
  assert.equal(remainingMs(5000, 9), 120)
  assert.equal(remainingMs(5000, NaN), 5000)
})

/* ----------------------------------------------------------- tap zones */

test('tap zones: near 30% is previous, the rest is next', () => {
  assert.equal(resolveTap(10, 400, false), 'prev')
  assert.equal(resolveTap(119, 400, false), 'prev')
  assert.equal(resolveTap(121, 400, false), 'next')
  assert.equal(resolveTap(390, 400, false), 'next')
})

test('tap zones mirror in RTL: the RIGHT edge is previous', () => {
  assert.equal(resolveTap(390, 400, true), 'prev')
  assert.equal(resolveTap(300, 400, true), 'prev')
  assert.equal(resolveTap(279, 400, true), 'next')
  assert.equal(resolveTap(10, 400, true), 'next')
})

test('a double tap is a heart only in the middle band', () => {
  assert.equal(isHeartBand(200, 400), true)
  assert.equal(isHeartBand(60, 400), false)
  assert.equal(isHeartBand(380, 400), false)
})

/* ----------------------------------------------------------- the deck */

const deck = (counts, unseenFlags, mode = 'tray') => ({
  authors: counts.length,
  frames: (a) => counts[a] ?? 0,
  unseen: (a) => !!unseenFlags[a],
  mode,
})

test('next frame within an author', () => {
  const m = advance({ author: 0, frame: 0 }, deck([3, 2], [true, true]), true)
  assert.deepEqual(m, { kind: 'frame', pos: { author: 0, frame: 1 } })
})

test('FINISHING: the last frame ends -> the next author WITH unseen stories', () => {
  const ctx = deck([2, 3, 1], [false, false, true])
  const m = advance({ author: 0, frame: 1 }, ctx, true)
  assert.deepEqual(m, { kind: 'author', pos: { author: 2, frame: 0 }, dir: 1 })   // author 1 is fully seen: skipped
})

test('FINISHING: the very last author closes the viewer (like Instagram)', () => {
  const ctx = deck([1, 2], [true, true])
  assert.deepEqual(advance({ author: 1, frame: 1 }, ctx, true), { kind: 'close' })
})

test('FINISHING with only seen authors left closes instead of replaying them', () => {
  const ctx = deck([1, 2, 2], [true, false, false])
  assert.deepEqual(advance({ author: 0, frame: 0 }, ctx, true), { kind: 'close' })
})

test('a TAP on the last frame goes to the adjacent author even if seen, and closes after the last', () => {
  const ctx = deck([1, 2], [true, false])
  assert.deepEqual(advance({ author: 0, frame: 0 }, ctx, false), { kind: 'author', pos: { author: 1, frame: 0 }, dir: 1 })
  assert.deepEqual(advance({ author: 1, frame: 1 }, ctx, false), { kind: 'close' })
})

test('opened from one profile: it closes after that author last frame', () => {
  const ctx = deck([2], [true], 'single')
  assert.deepEqual(advance({ author: 0, frame: 1 }, ctx, true), { kind: 'close' })
  assert.deepEqual(advance({ author: 0, frame: 1 }, ctx, false), { kind: 'close' })
})

test('previous: back a frame; on the first frame restart if it has played, else previous author', () => {
  const ctx = deck([3, 4], [true, true])
  assert.deepEqual(retreat({ author: 1, frame: 2 }, ctx, 100), { kind: 'frame', pos: { author: 1, frame: 1 } })
  assert.deepEqual(retreat({ author: 1, frame: 0 }, ctx, RESTART_AFTER_MS + 1), { kind: 'restart', pos: { author: 1, frame: 0 } })
  assert.deepEqual(retreat({ author: 1, frame: 0 }, ctx, 200), { kind: 'author', pos: { author: 0, frame: 2 }, dir: -1 })
})

test('previous on the very first frame of the very first author just restarts', () => {
  assert.deepEqual(retreat({ author: 0, frame: 0 }, deck([3], [true]), 10), { kind: 'restart', pos: { author: 0, frame: 0 } })
})

/* ----------------------------------------------------------- seen */

test('a story starts at the first unseen frame, else the first', () => {
  const f = frames(4)
  assert.equal(firstUnseenIndex(f, new Set()), 0)
  assert.equal(firstUnseenIndex(f, new Set(['s0', 's1'])), 2)
  assert.equal(firstUnseenIndex(f, new Set(['s0', 's1', 's2', 's3'])), 0)
  assert.equal(firstUnseenIndex([], new Set()), 0)
})

test('the ring goes grey only when every frame is seen', () => {
  const f = frames(3)
  assert.equal(allSeen(f, new Set(['s0', 's1'])), false)
  assert.equal(allSeen(f, new Set(['s0', 's1', 's2'])), true)
  assert.equal(allSeen([], new Set()), false)
})

test('a frame is seen after a second of play or when advanced past', () => {
  assert.equal(countsAsSeen(999), false)
  assert.equal(countsAsSeen(1000), true)
  assert.equal(countsAsSeen(50, true), true)
})

test('expired frames are dropped mid-view', () => {
  const now = Date.parse('2026-01-02T00:00:00Z')
  const f = [
    { storyId: 'a', expiresAt: '2026-01-01T23:59:59Z' },
    { storyId: 'b', expiresAt: '2026-01-02T00:00:01Z' },
    { storyId: 'c' },
  ]
  assert.deepEqual(liveFrames(f, now).map(x => x.storyId), ['b', 'c'])
})

/* ----------------------------------------------------------- receipts */

test('seen receipts are de-duplicated and sent as one batch', () => {
  const sentBatches = []
  const timers = []
  const b = createBatcher({
    send: ids => sentBatches.push(ids),
    delayMs: 1500,
    schedule: (fn) => { timers.push(fn); return timers.length },
    cancel: () => {},
  })
  assert.equal(b.add('s1'), true)
  assert.equal(b.add('s1'), false)       // duplicate while queued
  assert.equal(b.add('s2'), true)
  assert.equal(b.pending(), 2)
  timers[0]()                             // the debounce fires
  assert.deepEqual(sentBatches, [['s1', 's2']])
  assert.equal(b.add('s1'), false)       // and never again after it was sent
  assert.equal(b.add('s3'), true)
  b.flush()                               // closing the viewer flushes now
  assert.deepEqual(sentBatches, [['s1', 's2'], ['s3']])
})

test('flush with nothing queued sends nothing', () => {
  let n = 0
  createBatcher({ send: () => { n++ } }).flush()
  assert.equal(n, 0)
})

/* ----------------------------------------------------------- text */

test('the handle is one isolated left-to-right run', () => {
  assert.equal(isolateHandle('@sara.k'), '⁦@sara.k⁩')
  assert.equal(isolateHandle('سارا'), '')
  assert.equal(isolateHandle(null), '')
})

test('the bar speaks its position', () => {
  assert.equal(barLabel(1, 5), 'Story 2 of 5')
  assert.equal(barLabel(0, 0), 'Story 1 of 1')
})
