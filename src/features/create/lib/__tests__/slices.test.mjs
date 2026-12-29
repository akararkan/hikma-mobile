// Slice planning. Run: node --test src/features/create/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import { canSplit, maxSlides, planSlices, cutFractions } from '../slices.ts'

test('only a lone IMAGE outside the accepted range can be cut', () => {
  assert.equal(canSplit(1000, 6000), true)               // 1:6 screenshot
  assert.equal(canSplit(4000, 1000), true)               // 4:1 panorama
  assert.equal(canSplit(1000, 1000), false)              // inside the range
  assert.equal(canSplit(1080, 1350), false)              // 4:5
  assert.equal(canSplit(1000, 6000, { isImage: false }), false)
  assert.equal(canSplit(undefined, 6000), false)
  assert.equal(canSplit(0, 6000), false)
})

test('the post must have room for at least two slides', () => {
  assert.equal(canSplit(1000, 6000, { itemsInPost: 1 }), true)
  assert.equal(canSplit(1000, 6000, { itemsInPost: 9 }), true)    // 8 others + 2 = 10
  assert.equal(canSplit(1000, 6000, { itemsInPost: 10 }), false)  // 9 others + 2 = 11 > 10
  assert.equal(maxSlides(1), 10)
  assert.equal(maxSlides(4), 7)
})

test('a 1:6 screenshot is cut into equal bands that land inside the range', () => {
  const p = planSlices(1000, 6000)
  assert.equal(p.axis, 'y')
  assert.equal(p.count, 5)                                // ceil(0.75 / (1/6)) = 5 → 1000 × 1200 (5:6 = 0.83)
  assert.equal(p.inRange, true)
  assert.equal(p.rects.reduce((n, r) => n + r.height, 0), 6000)      // every pixel row used exactly once
  assert.ok(p.rects.every(r => r.width === 1000 && r.originX === 0))
  assert.deepEqual(p.rects.map(r => r.originY), [0, 1200, 2400, 3600, 4800])
})

test('a 4:1 panorama is cut into columns', () => {
  const p = planSlices(4000, 1000)
  assert.equal(p.axis, 'x')
  assert.equal(p.count, 3)                                // ceil(4 / 1.91) = 3 → 1333 × 1000 (1.33)
  assert.equal(p.inRange, true)
  assert.equal(p.rects.reduce((n, r) => n + r.width, 0), 4000)
  assert.ok(p.rects.every(r => r.height === 1000 && r.originY === 0))
})

test('uneven sizes still cover the picture with no gap and no overlap', () => {
  const p = planSlices(1001, 6007, { count: 4 })
  let y = 0
  for (const r of p.rects) { assert.equal(r.originY, y); y += r.height }
  assert.equal(y, 6007)
})

test('the count is clamped to what the post can hold, and refused below two', () => {
  assert.equal(planSlices(1000, 20000, { itemsInPost: 1 }).count, 10)
  assert.equal(planSlices(1000, 6000, { itemsInPost: 7 }).count, 4)       // room = 4
  assert.equal(planSlices(1000, 6000, { itemsInPost: 10 }), null)
  assert.equal(planSlices(1000, 6000, { count: 1 }).count, 2)             // at least two
  assert.equal(planSlices(0, 6000), null)
})

test('too few slides for the shape are reported as out of range, never hidden', () => {
  assert.equal(planSlices(1000, 6000, { count: 2 }).inRange, false)       // 2 bands of 1:3 are still too tall
})

test('cut lines are the interior boundaries as fractions', () => {
  assert.deepEqual(cutFractions(planSlices(1000, 6000, { count: 4 })), [0.25, 0.5, 0.75])
  assert.deepEqual(cutFractions(planSlices(1000, 6000, { count: 2 })), [0.5])
})
