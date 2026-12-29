// Composer layout picker model. Run: node --test src/features/posts/lib/__tests__/
import test from 'node:test'
import assert from 'node:assert/strict'
import { activeLayoutKey, defaultLayoutKey, layoutFromKey, layoutKeysFor } from '../composeLayout.ts'

test('options: none for one item; Columns / Rows / Slides for two or three; Grid joins from four', () => {
  assert.deepEqual(layoutKeysFor(1), [])
  assert.deepEqual(layoutKeysFor(2), ['COLUMNS', 'ROWS', 'SLIDES'])
  assert.deepEqual(layoutKeysFor(3), ['COLUMNS', 'ROWS', 'SLIDES'])
  assert.deepEqual(layoutKeysFor(4), ['COLUMNS', 'ROWS', 'GRID', 'SLIDES'])
  assert.deepEqual(layoutKeysFor(10), ['COLUMNS', 'ROWS', 'GRID', 'SLIDES'])
})

test('default follows the first picture: tall → Columns, wide / square / unknown → Rows', () => {
  assert.equal(defaultLayoutKey({ width: 1080, height: 1920 }), 'COLUMNS')
  assert.equal(defaultLayoutKey({ width: 1920, height: 1080 }), 'ROWS')
  assert.equal(defaultLayoutKey({ width: 1000, height: 1000 }), 'ROWS')
  assert.equal(defaultLayoutKey({}), 'ROWS')
  assert.equal(defaultLayoutKey(null), 'ROWS')
})

test('a pick survives while it applies; Grid falls back when the count drops under four', () => {
  assert.equal(activeLayoutKey('SLIDES', 3, { width: 1, height: 2 }), 'SLIDES')
  assert.equal(activeLayoutKey('GRID', 4), 'GRID')
  assert.equal(activeLayoutKey('GRID', 3, { width: 1080, height: 1920 }), 'COLUMNS')
  assert.equal(activeLayoutKey(null, 2, { width: 1920, height: 1080 }), 'ROWS')
  assert.equal(activeLayoutKey('ROWS', 1), null)
})

test('keys map to the server layout: GRID for two to four, MOSAIC for five or more, Slides = CAROUSEL', () => {
  assert.deepEqual(layoutFromKey('COLUMNS', 3), { mode: 'GRID', arrangement: 'COLUMNS' })
  assert.deepEqual(layoutFromKey('ROWS', 2), { mode: 'GRID', arrangement: 'ROWS' })
  assert.deepEqual(layoutFromKey('GRID', 4), { mode: 'GRID', arrangement: null })
  assert.deepEqual(layoutFromKey('GRID', 7), { mode: 'MOSAIC', arrangement: null })
  assert.deepEqual(layoutFromKey('ROWS', 6), { mode: 'MOSAIC', arrangement: 'ROWS' })
  assert.deepEqual(layoutFromKey('SLIDES', 5), { mode: 'CAROUSEL', arrangement: null })
  assert.deepEqual(layoutFromKey(null, 1), { mode: 'SINGLE', arrangement: null })
})
