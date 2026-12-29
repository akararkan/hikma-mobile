// SegmentedControl active-pill regression guard (docs/SAFE_AREAS.md "Segmented control pill").
// Run: node --test src/shared/ui/__tests__/segmentedGeometry.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { thumbBoxFor, sameBox, slideDuration } from '../segmentedGeometry.ts'

const cells = { foryou: { x: 4, width: 170 }, latest: { x: 174, width: 170 } }

test('the pill exists as soon as the ACTIVE cell is measured (no opacity gate)', () => {
  assert.deepEqual(thumbBoxFor(cells, 'foryou'), { x: 4, width: 170 })
  assert.deepEqual(thumbBoxFor(cells, 'latest'), { x: 174, width: 170 })
})

test('no box until the active cell has reported a usable layout', () => {
  assert.equal(thumbBoxFor({}, 'foryou'), null)
  assert.equal(thumbBoxFor({ foryou: { x: 0, width: 0 } }, 'foryou'), null)
  assert.equal(thumbBoxFor({ foryou: { x: NaN, width: 10 } }, 'foryou'), null)
  assert.equal(thumbBoxFor({ latest: { x: 174, width: 170 } }, 'foryou'), null)
})

test('sub-pixel onLayout jitter is the same box (no re-render, no restarted slide)', () => {
  assert.equal(sameBox({ x: 4, width: 170 }, { x: 4.1, width: 170.2 }), true)
  assert.equal(sameBox({ x: 4, width: 170 }, { x: 174, width: 170 }), false)
  assert.equal(sameBox(null, null), true)
  assert.equal(sameBox(null, { x: 0, width: 1 }), false)
})

test('first placement snaps; later moves slide; reduced motion never slides', () => {
  const a = { x: 4, width: 170 }, b = { x: 174, width: 170 }
  assert.equal(slideDuration(null, a, 200), 0)       // first placement
  assert.equal(slideDuration(a, b, 200), 200)        // tab change
  assert.equal(slideDuration(a, b, 0), 0)            // reduced motion
  assert.equal(slideDuration(a, { x: 4.1, width: 170 }, 200), 0) // jitter
})

test('RTL: x is PHYSICAL — the pill follows the measured cell, not a logical side', () => {
  // in an RTL row the first option sits at the right; onLayout reports that physical x
  const rtl = { foryou: { x: 174, width: 170 }, latest: { x: 4, width: 170 } }
  assert.deepEqual(thumbBoxFor(rtl, 'foryou'), { x: 174, width: 170 })
  assert.deepEqual(thumbBoxFor(rtl, 'latest'), { x: 4, width: 170 })
})
