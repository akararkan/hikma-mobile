// Run: node --test src/shared/lib/__tests__/zoomMath.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { clampScale, fitContent, maxTranslate, clampTranslate, pinchTransform, doubleTapTransform, shouldDismiss, dismissProgress, decodeWindow, isZoomed, pagerOwnsGesture, MAX_ZOOM, DOUBLE_TAP_ZOOM, growStart } from '../zoomMath.ts'

const VP = { width: 400, height: 800 }
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`)

test('zoom is clamped to 1..4 and survives garbage', () => {
  assert.equal(clampScale(0.2), 1)
  assert.equal(clampScale(9), MAX_ZOOM)
  assert.equal(clampScale(2.5), 2.5)
  assert.equal(clampScale(NaN), 1)
  assert.equal(clampScale(undefined), 1)
})

test('a picture is fitted, never stretched, never larger than the viewport', () => {
  assert.deepEqual(fitContent(VP, 0.5), { width: 400, height: 800 })       // exactly the viewport ratio
  assert.deepEqual(fitContent(VP, 1), { width: 400, height: 400 })         // square: letterboxed top/bottom
  const wide = fitContent(VP, 4)
  assert.deepEqual(wide, { width: 400, height: 100 })
  const tall = fitContent(VP, 0.25)
  assert.deepEqual(tall, { width: 200, height: 800 })
  assert.deepEqual(fitContent({ width: 0, height: 800 }, 1), { width: 0, height: 0 })
  assert.deepEqual(fitContent(VP, 0), { width: 400, height: 400 })         // unknown ratio → square, not NaN
})

test('panning reach grows with zoom and is zero while the picture fits', () => {
  const c = fitContent(VP, 1)                                   // 400×400
  assert.deepEqual(maxTranslate(1, c, VP), { x: 0, y: 0 })
  const m = maxTranslate(4, c, VP)
  close(m.x, (400 * 4 - 400) / 2)
  close(m.y, (400 * 4 - 800) / 2)
  assert.deepEqual(clampTranslate(1, { x: 99, y: -99 }, c, VP), { x: 0, y: 0 })
  assert.deepEqual(clampTranslate(4, { x: 99999, y: -99999 }, c, VP), { x: m.x, y: -m.y })
  assert.deepEqual(clampTranslate(4, { x: NaN, y: 5 }, c, VP), { x: 0, y: 5 })
})

test('pinch keeps the point under the fingers fixed', () => {
  const c = fitContent(VP, 1)
  const t = pinchTransform({ scale: 1, x: 0, y: 0 }, 2, { x: 100, y: 0 }, c, VP)
  assert.equal(t.scale, 2)
  // the focal point (100, 0) must map to itself: focal = x + (focal − x_start)·k  →  x = focal − (focal − 0)·2 = −100
  close(t.x, -100)
  close(t.y, 0)
  const capped = pinchTransform({ scale: 3, x: 0, y: 0 }, 5, { x: 0, y: 0 }, c, VP)
  assert.equal(capped.scale, MAX_ZOOM)
  const back = pinchTransform({ scale: 2, x: -100, y: 0 }, 0.1, { x: 0, y: 0 }, c, VP)
  assert.equal(back.scale, 1)
  assert.deepEqual({ x: back.x, y: back.y }, { x: 0, y: 0 })
})

test('double tap toggles between 1× and 2.5× around the tap and stays inside the picture', () => {
  const c = fitContent(VP, 0.5)                                 // fills the viewport
  const zoomed = doubleTapTransform({ scale: 1, x: 0, y: 0 }, { x: 150, y: 0 }, c, VP)
  assert.equal(zoomed.scale, DOUBLE_TAP_ZOOM)
  const m = maxTranslate(DOUBLE_TAP_ZOOM, c, VP)
  assert.ok(Math.abs(zoomed.x) <= m.x + 1e-9 && Math.abs(zoomed.y) <= m.y + 1e-9)
  const reset = doubleTapTransform(zoomed, { x: 0, y: 0 }, c, VP)
  assert.deepEqual(reset, { scale: 1, x: 0, y: 0 })
})

test('swipe down dismisses only when not zoomed', () => {
  assert.equal(shouldDismiss(200, 0, 1, 800), true)
  assert.equal(shouldDismiss(50, 0, 1, 800), false)
  assert.equal(shouldDismiss(40, 1200, 1, 800), true)           // a quick flick
  assert.equal(shouldDismiss(10, 1200, 1, 800), false)
  assert.equal(shouldDismiss(500, 2000, 2, 800), false)         // zoomed: the drag pans instead
  assert.equal(shouldDismiss(500, 2000, 1.005, 800), true)      // within the tolerance of 1×
  assert.equal(isZoomed(1.2), true)
  assert.equal(pagerOwnsGesture(1), true)
  assert.equal(pagerOwnsGesture(2), false)
})

test('dismiss progress is 0..1', () => {
  assert.equal(dismissProgress(0, 800), 0)
  assert.equal(dismissProgress(200, 800), 0.5)
  assert.equal(dismissProgress(9999, 800), 1)
  assert.equal(dismissProgress(-50, 800), 0)
  assert.equal(dismissProgress(10, 0), 0)
})

test('at most 3 full-size images stay decoded: the current one and its neighbours', () => {
  assert.deepEqual(decodeWindow(0, 10), [0, 1])
  assert.deepEqual(decodeWindow(5, 10), [4, 5, 6])
  assert.deepEqual(decodeWindow(9, 10), [8, 9])
  assert.deepEqual(decodeWindow(0, 1), [0])
  assert.deepEqual(decodeWindow(0, 0), [])
  assert.deepEqual(decodeWindow(99, 4), [2, 3])
  assert.deepEqual(decodeWindow(2, 10, 1), [2])
  assert.deepEqual(decodeWindow(2, 10, 4), [1, 2, 3, 4])
  assert.ok(decodeWindow(3, 100, 3).length <= 3)
  assert.deepEqual(decodeWindow(2, 5, 5), [0, 1, 2, 3, 4])
})


test('growStart: the viewer starts centred on the card, scaled to its width', () => {
  const g = growStart({ x: 20, y: 300, width: 350, height: 262 }, { width: 390, height: 844 })
  assert.equal(g.scale, 350 / 390)
  assert.equal(g.x, 20 + 175 - 195)                    // card centre − window centre, horizontally
  assert.equal(g.y, 300 + 131 - 422)
})

test('growStart: a card in the top-left corner pulls the start up and to the left; one off-screen still works', () => {
  const tl = growStart({ x: 0, y: 0, width: 100, height: 100 }, { width: 400, height: 800 })
  assert.ok(tl.x < 0 && tl.y < 0 && tl.scale === 0.25)
  const below = growStart({ x: 0, y: 2000, width: 390, height: 200 }, { width: 390, height: 844 })
  assert.ok(below.y > 0)
})

test('growStart: nothing to grow from → null (the viewer falls back to its plain fade)', () => {
  assert.equal(growStart(null, { width: 390, height: 844 }), null)
  assert.equal(growStart({ x: 0, y: 0, width: 0, height: 10 }, { width: 390, height: 844 }), null)
  assert.equal(growStart({ x: NaN, y: 0, width: 100, height: 100 }, { width: 390, height: 844 }), null)
  assert.equal(growStart({ x: 0, y: 0, width: 390, height: 844 }, { width: 390, height: 844 }), null)   // already full-screen
  assert.equal(growStart({ x: 0, y: 0, width: 100, height: 100 }, { width: 0, height: 0 }), null)
})

test('growStart: a tiny card is clamped to a minimum scale so the first frame is still visible', () => {
  assert.equal(growStart({ x: 5, y: 5, width: 4, height: 4 }, { width: 390, height: 844 }).scale, 0.08)
  assert.equal(growStart({ x: 5, y: 5, width: 1, height: 1 }, { width: 390, height: 844 }), null)      // 1px or less: no real card
})
