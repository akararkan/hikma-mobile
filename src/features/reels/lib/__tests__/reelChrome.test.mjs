// Reel chrome geometry: the rail must never sit on the clock chip again. Run: node --test src/features/reels/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  RAIL_PLATE, RAIL_PLATE_ALPHA, RAIL_COUNT_H, RAIL_GAP, CLOCK_TOP, CLOCK_RAIL_GAP, CLOCK_ROW_H, PROGRESS_HIT_H,
  RAIL_BOTTOM_OFFSET, RAIL_EXTENT, railExtent, railBottomFor, railFits,
} from '../reelChrome.ts'

test('the rail starts above the clock chip, with a gap — the ••• button can never sit under it', () => {
  assert.equal(CLOCK_TOP, PROGRESS_HIT_H + CLOCK_ROW_H)
  assert.ok(RAIL_BOTTOM_OFFSET >= CLOCK_TOP + CLOCK_RAIL_GAP)
  for (const inset of [0, 34, 69, 95, 120]) {
    const railBottom = railBottomFor(inset)
    const clockTop = inset + CLOCK_TOP
    assert.ok(railBottom >= clockTop + CLOCK_RAIL_GAP, `inset ${inset}`)
  }
})

test('every rail button is a 44pt plate (the minimum touch target)', () => {
  assert.ok(RAIL_PLATE >= 44)
})

test('the plate keeps a white icon at ≥3:1 even over a pure white frame', () => {
  const lum = c => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }
  // black at alpha over white → a grey of (1 - alpha) * 255
  const grey = (1 - RAIL_PLATE_ALPHA) * 255
  const ratio = (1 + 0.05) / (lum(grey) + 0.05)
  assert.ok(ratio >= 3, `contrast ${ratio.toFixed(2)}`)
})

test('rail height: four counted buttons + More, with the gaps between', () => {
  assert.equal(railExtent(4, 1), 4 * (RAIL_PLATE + RAIL_COUNT_H) + RAIL_PLATE + 4 * RAIL_GAP)
  assert.equal(RAIL_EXTENT, railExtent(4, 1))
  assert.equal(railExtent(0, 0), 0)
  assert.equal(railExtent(0, 1), RAIL_PLATE)
})

test('the rail clears the top chrome on small phones (568 / 640 / 667 pt tall)', () => {
  // bottomInset = tab bar (49 + safe area) + 12; chrome bottom = status bar + tabs row
  const cases = [
    { h: 568, inset: 49 + 8 + 12, chromeBottom: 20 + 6 + 46 },     // iPhone SE
    { h: 640, inset: 56 + 8 + 12, chromeBottom: 24 + 6 + 46 },     // small Android
    { h: 667, inset: 49 + 8 + 12, chromeBottom: 20 + 6 + 46 },     // iPhone 8
    { h: 844, inset: 49 + 34 + 12, chromeBottom: 47 + 6 + 46 },    // iPhone 14
  ]
  for (const c of cases) assert.ok(railFits(c.h, c.inset, c.chromeBottom), `${c.h}pt tall`)
})

test('railFits says no when a screen really is too short', () => {
  assert.equal(railFits(420, 60, 70), false)
})
