// Create-flow brief §4.2 — AppSheet detents, snapping, cycling, nesting.
// Run: node --test src/shared/ui/__tests__/appSheetLogic.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  resolveStops, plateHeight, stopOffsets, stopIndexFor, resolveSnap, constrainDrag, rubberBand,
  cycleDetent, stepDetent, createSheetStack, openDelay, presentationFor, fullHeight,
  FLICK_VELOCITY, MAX_DEPTH,
} from '../appSheetLogic.ts'

const base = { screenH: 800, topInset: 40, keyboardH: 0 }

test('fullHeight is ~92% of the screen, below the status bar, above the keyboard', () => {
  assert.equal(fullHeight(base), 736)                                       // 0.92 * 800
  assert.equal(fullHeight({ screenH: 800, topInset: 40, keyboardH: 400 }), 352)  // 800-400-40-8
  assert.ok(fullHeight({ screenH: 200, topInset: 100, keyboardH: 150 }) >= 120) // never collapses
})

test('stops are ascending, with fit measured from content and half at 50%', () => {
  const stops = resolveStops(['fit', 'half', 'full'], { ...base, contentH: 220 })
  assert.deepEqual(stops.map(s => s.detent), ['fit', 'half', 'full'])
  assert.deepEqual(stops.map(s => s.height), [220, 400, 736])
  assert.equal(plateHeight(stops), 736)
})

test('detent order in the prop does not matter; only the subset does', () => {
  const stops = resolveStops(['full', 'half'], { ...base, contentH: 100 })
  assert.deepEqual(stops.map(s => s.detent), ['half', 'full'])
})

test('a fit as tall as half collapses into one stop (no no-op flick)', () => {
  const stops = resolveStops(['fit', 'half'], { ...base, contentH: 404 })
  assert.equal(stops.length, 1)
  assert.equal(stops[0].height, 404)
})

test('fit is clamped to full and to a sane minimum', () => {
  assert.equal(resolveStops(['fit'], { ...base, contentH: 5000 })[0].height, 736)
  assert.equal(resolveStops(['fit'], { ...base, contentH: 10 })[0].height, 120)
})

test('before measuring, fit is provisionally half', () => {
  assert.equal(resolveStops(['fit', 'full'], { ...base, contentH: null })[0].height, 400)
})

test('empty detent list falls back to fit', () => {
  assert.deepEqual(resolveStops([], { ...base, contentH: 200 }).map(s => s.detent), ['fit'])
})

test('offsets: tallest stop is 0, shorter stops are pushed down', () => {
  const stops = resolveStops(['fit', 'half', 'full'], { ...base, contentH: 220 })
  assert.deepEqual(stopOffsets(stops), [0, 336, 516])
})

test('stopIndexFor falls back to the closest detent when one was merged away', () => {
  const stops = resolveStops(['half', 'full'], { ...base })
  assert.equal(stopIndexFor(stops, 'half'), 0)
  assert.equal(stopIndexFor(stops, 'fit'), 0)       // nearest to "fit" is half
  assert.equal(stopIndexFor(stops, 'full'), 1)
})

const snap = (over) => resolveSnap({
  offsets: [0, 336, 516], dismissOffset: 736, y: 0, velocityY: 0, dismissible: true, ...over,
})

test('slow release snaps to the nearest detent', () => {
  assert.deepEqual(snap({ y: 100 }), { kind: 'detent', index: 0 })
  assert.deepEqual(snap({ y: 300 }), { kind: 'detent', index: 1 })
  assert.deepEqual(snap({ y: 480 }), { kind: 'detent', index: 2 })
})

test('flick down moves ONE stop down, in the flick direction', () => {
  assert.deepEqual(snap({ y: 20, velocityY: FLICK_VELOCITY + 1 }), { kind: 'detent', index: 1 })
  assert.deepEqual(snap({ y: 340, velocityY: 900 }), { kind: 'detent', index: 2 })
})

test('flick up moves one stop up, and tops out at the tallest', () => {
  assert.deepEqual(snap({ y: 520, velocityY: -900 }), { kind: 'detent', index: 1 })
  assert.deepEqual(snap({ y: 340, velocityY: -900 }), { kind: 'detent', index: 0 })
  assert.deepEqual(snap({ y: 0, velocityY: -900 }), { kind: 'detent', index: 0 })
})

test('a flick exactly at the threshold is not a flick', () => {
  assert.deepEqual(snap({ y: 20, velocityY: FLICK_VELOCITY }), { kind: 'detent', index: 0 })
})

test('flick down from the lowest stop dismisses; a non-dismissible sheet stays', () => {
  assert.deepEqual(snap({ y: 516, velocityY: 900 }), { kind: 'dismiss' })
  assert.deepEqual(snap({ y: 516, velocityY: 900, dismissible: false }), { kind: 'detent', index: 2 })
})

test('dragging far below the lowest stop dismisses; a little does not', () => {
  // lowest height = 736 - 516 = 220; 30% = 66
  assert.deepEqual(snap({ y: 516 + 60 }), { kind: 'detent', index: 2 })
  assert.deepEqual(snap({ y: 516 + 80 }), { kind: 'dismiss' })
  assert.deepEqual(snap({ y: 516 + 200, dismissible: false }), { kind: 'detent', index: 2 })
})

test('a single-stop sheet: flick down dismisses, slow small drag springs back', () => {
  const one = { offsets: [0], dismissOffset: 300, dismissible: true }
  assert.deepEqual(resolveSnap({ ...one, y: 40, velocityY: 0 }), { kind: 'detent', index: 0 })
  assert.deepEqual(resolveSnap({ ...one, y: 40, velocityY: 800 }), { kind: 'dismiss' })
  assert.deepEqual(resolveSnap({ ...one, y: 120, velocityY: 0 }), { kind: 'dismiss' })
})

test('rubber band resists and is bounded by its limit', () => {
  assert.equal(rubberBand(0), 0)
  assert.equal(rubberBand(-5), 0)
  const a = rubberBand(50), b = rubberBand(500), c = rubberBand(5000)
  assert.ok(a > 0 && a < 50)
  assert.ok(b > a && b < 80)
  assert.ok(c > b && c < 80)
})

test('constrainDrag: past the top it resists upward; non-dismissible resists below', () => {
  assert.equal(constrainDrag(100, 0, 516, true), 100)
  assert.ok(constrainDrag(-60, 0, 516, true) < 0 && constrainDrag(-60, 0, 516, true) > -60)
  assert.equal(constrainDrag(600, 0, 516, true), 600)                 // dismissible: free
  const stuck = constrainDrag(700, 0, 516, false)
  assert.ok(stuck > 516 && stuck < 516 + 40)
})

test('handle button cycles collapsed -> half -> full -> collapsed', () => {
  const stops = resolveStops(['fit', 'half', 'full'], { ...base, contentH: 220 })
  assert.equal(cycleDetent(stops, 'fit'), 'half')
  assert.equal(cycleDetent(stops, 'half'), 'full')
  assert.equal(cycleDetent(stops, 'full'), 'fit')
})

test('cycling a one-stop sheet is a no-op', () => {
  const stops = resolveStops(['fit'], { ...base, contentH: 220 })
  assert.equal(cycleDetent(stops, 'fit'), 'fit')
})

test('screen-reader step clamps and never wraps or dismisses', () => {
  const stops = resolveStops(['half', 'full'], { ...base })
  assert.equal(stepDetent(stops, 'half', 1), 'full')
  assert.equal(stepDetent(stops, 'full', 1), 'full')
  assert.equal(stepDetent(stops, 'half', -1), 'half')
})

test('nesting: depth counts from 1, the third level reports exceeded, top tracks the latest', () => {
  assert.equal(MAX_DEPTH, 2)
  const s = createSheetStack()
  assert.deepEqual(s.push('a'), { depth: 1, exceeded: false })
  assert.deepEqual(s.push('b'), { depth: 2, exceeded: false })
  assert.deepEqual(s.push('c'), { depth: 3, exceeded: true })
  assert.equal(s.isTop('c'), true)
  assert.equal(s.isTop('b'), false)
  s.remove('c')
  assert.equal(s.isTop('b'), true)
  s.remove('b')
  assert.equal(s.isTop('a'), true)
  assert.equal(s.size(), 1)
})

test('nesting: pushing the same id twice does not duplicate', () => {
  const s = createSheetStack()
  s.push('a'); s.push('a')
  assert.equal(s.size(), 1)
  assert.equal(s.depthOf('a'), 1)
  assert.equal(s.depthOf('zzz'), 0)
})

test('a second sheet waits for the first animation; never negative', () => {
  assert.equal(openDelay(1000, 1180), 180)
  assert.equal(openDelay(1000, 900), 0)
  assert.equal(openDelay(1000, 1000), 0)
})

test('a sheet opened while a modal sheet is still closing waits until that one is gone', () => {
  /* menu → "Delete post" → confirm: the confirm asks at +90 ms, the menu's window is gone at +330 ms */
  assert.equal(openDelay(1090, 0, 1330), 240)
  assert.equal(openDelay(1090, 1200, 1330), 240)   // the later of the two wins
  assert.equal(openDelay(1400, 1200, 1330), 0)     // both already over
})

test('width >= 840 presents a centred panel', () => {
  assert.equal(presentationFor(390), 'sheet')
  assert.equal(presentationFor(839), 'sheet')
  assert.equal(presentationFor(840), 'panel')
  assert.equal(presentationFor(1280), 'panel')
})
