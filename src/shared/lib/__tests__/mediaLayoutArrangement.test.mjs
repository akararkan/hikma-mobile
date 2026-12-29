// Author-chosen tile arrangements (layout.arrangement COLUMNS / ROWS). Run: node --test src/shared/lib/__tests__/
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveMediaLayout } from '../mediaLayout.ts'

const img = (w, h) => ({ kind: 'IMAGE', width: w, height: h })
const W = 300
/* [x, y, w, h] of every cell, in units of the (square) frame, rounded. */
const cells = (n, opts) => {
  const r = resolveMediaLayout(Array.from({ length: n }, () => img(1200, 900)), { gap: 0, ...opts }, W)
  return { r, rects: r.cells.map(c => [c.rect.x, c.rect.y, c.rect.width, c.rect.height].map(v => Math.round((v / W) * 1000) / 1000)) }
}

test('two items: COLUMNS side by side, ROWS one above the other, whatever their shape', () => {
  assert.deepEqual(cells(2, { mode: 'GRID', arrangement: 'COLUMNS' }).rects, [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]])
  assert.deepEqual(cells(2, { mode: 'GRID', arrangement: 'ROWS' }).rects, [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]])
})

test('three items: COLUMNS = big first on the leading side; ROWS = big first on top, two under it', () => {
  assert.deepEqual(cells(3, { mode: 'GRID', arrangement: 'COLUMNS' }).rects, [[0, 0, 0.5, 1], [0.5, 0, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]])
  assert.deepEqual(cells(3, { mode: 'GRID', arrangement: 'ROWS' }).rects, [[0, 0, 1, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]])
})

test('four items: automatic is 2 x 2; COLUMNS = big + three stacked; ROWS = big + three in a row', () => {
  assert.deepEqual(cells(4, { mode: 'GRID' }).rects, [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]])
  assert.deepEqual(cells(4, { mode: 'GRID', arrangement: 'COLUMNS' }).rects,
    [[0, 0, 0.667, 1], [0.667, 0, 0.333, 0.333], [0.667, 0.333, 0.333, 0.333], [0.667, 0.667, 0.333, 0.333]])
  assert.deepEqual(cells(4, { mode: 'GRID', arrangement: 'ROWS' }).rects,
    [[0, 0, 1, 0.667], [0, 0.667, 0.333, 0.333], [0.333, 0.667, 0.333, 0.333], [0.667, 0.667, 0.333, 0.333]])
})

test('five or more (mosaic): the arrangement shapes the four tiles and the last one carries +N', () => {
  const { r, rects } = cells(7, { mode: 'MOSAIC', arrangement: 'ROWS' })
  assert.equal(r.mode, 'MOSAIC')
  assert.equal(r.arrangement, 'ROWS')
  assert.equal(rects.length, 4)
  assert.deepEqual(rects[0], [0, 0, 1, 0.667])
  assert.equal(r.cells[3].plus, 3)
})

test('right-to-left mirrors the big column to the right', () => {
  const { rects } = cells(3, { mode: 'GRID', arrangement: 'COLUMNS', rtl: true })
  assert.deepEqual(rects[0], [0.5, 0, 0.5, 1])
})

test('the frame stays square and the arrangement is reported; carousel and single never carry one', () => {
  const { r } = cells(3, { mode: 'GRID', arrangement: 'ROWS' })
  assert.equal(r.frameRatio, 1)
  assert.equal(r.arrangement, 'ROWS')
  assert.equal(cells(3, { mode: 'CAROUSEL', arrangement: 'ROWS' }).r.arrangement, null)
  assert.equal(cells(1, { arrangement: 'ROWS' }).r.arrangement, null)
  assert.equal(cells(3, { mode: 'GRID', arrangement: 'DIAGONAL' }).r.arrangement, null)
})
