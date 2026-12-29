// RTL carousel offsets. Run: node --test src/shared/lib/__tests__/carouselRtl.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { carouselOffsetsMirrored, pageFromOffset, offsetForPage } from '../carouselRtl.ts'

test('only Android in RTL reports mirrored offsets', () => {
  assert.equal(carouselOffsetsMirrored(true, 'android'), true)
  assert.equal(carouselOffsetsMirrored(true, 'ios'), false)
  assert.equal(carouselOffsetsMirrored(true, 'web'), false)
  assert.equal(carouselOffsetsMirrored(false, 'android'), false)
  assert.equal(carouselOffsetsMirrored(false, 'ios'), false)
})

test('LTR / iOS / web: page i is at i · width', () => {
  for (const [rtl, os] of [[false, 'android'], [true, 'ios'], [true, 'web'], [false, 'web']]) {
    const m = carouselOffsetsMirrored(rtl, os)
    for (let i = 0; i < 5; i++) {
      assert.equal(offsetForPage(i, 390, 5, m), i * 390)
      assert.equal(pageFromOffset(i * 390, 390, 5, m), i)
    }
  }
})

test('Android RTL: the first page is at the MAX offset and the last at 0', () => {
  const m = carouselOffsetsMirrored(true, 'android')
  assert.equal(offsetForPage(0, 390, 5, m), 4 * 390)
  assert.equal(offsetForPage(4, 390, 5, m), 0)
  assert.equal(pageFromOffset(4 * 390, 390, 5, m), 0)
  assert.equal(pageFromOffset(0, 390, 5, m), 4)
})

test('offset ↔ page round-trips in every mode, and a drag in between rounds to the nearest page', () => {
  for (const m of [false, true]) {
    for (let i = 0; i < 6; i++) assert.equal(pageFromOffset(offsetForPage(i, 360, 6, m), 360, 6, m), i)
    assert.equal(pageFromOffset(offsetForPage(2, 360, 6, m) + 100, 360, 6, m), 2)           // under half a page: stays on page 2
    assert.equal(pageFromOffset(offsetForPage(2, 360, 6, m) + 200, 360, 6, m), m ? 1 : 3)   // over half a page: the neighbour (mirrored runs the other way)
  }
})

test('web RTL scrollLeft is negative: the absolute value is used', () => {
  assert.equal(pageFromOffset(-2 * 390, 390, 5, false), 2)
})

test('degenerate input never throws and stays in range', () => {
  assert.equal(pageFromOffset(NaN, 390, 5, true), 4)       // NaN → offset 0 → last page when mirrored
  assert.equal(pageFromOffset(100, 0, 5, false), 0)
  assert.equal(pageFromOffset(9999, 390, 5, false), 4)
  assert.equal(pageFromOffset(100, 390, 0, false), 0)
})
