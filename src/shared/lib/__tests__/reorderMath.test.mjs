// Drag-reorder maths. Run: node --test src/shared/lib/__tests__/reorderMath.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  moveInList, shiftForDrag, dropIndex, slotWhileDragging, offsetForSlot, moveAnnouncement,
  gridColumns, gridHeight, slotOrigin, slotFromPoint, dropMarker,
} from '../reorderMath.ts'

test('moveInList moves one element and never mutates the input', () => {
  const a = ['a', 'b', 'c', 'd']
  assert.deepEqual(moveInList(a, 0, 2), ['b', 'c', 'a', 'd'])
  assert.deepEqual(moveInList(a, 3, 1), ['a', 'd', 'b', 'c'])
  assert.deepEqual(a, ['a', 'b', 'c', 'd'])
  assert.deepEqual(moveInList(a, 2, 2), a)
  assert.deepEqual(moveInList(a, -5, 99), ['b', 'c', 'd', 'a'])          // clamped to the ends
  assert.deepEqual(moveInList([], 0, 1), [])
})

test('a drag to the right moves toward a higher index in LTR and a lower one in RTL', () => {
  assert.equal(shiftForDrag(130, 64, false), 2)
  assert.equal(shiftForDrag(-130, 64, false), -2)
  assert.equal(shiftForDrag(130, 64, true), -2)
  assert.equal(shiftForDrag(-130, 64, true), 2)
  assert.equal(shiftForDrag(20, 64, false), 0)                           // under half a slot: stays
  assert.equal(shiftForDrag(40, 64, false), 1)
  assert.equal(shiftForDrag(100, 0, false), 0)
  assert.equal(shiftForDrag(NaN, 64, false), 0)
})

test('dropIndex stays inside the list', () => {
  assert.equal(dropIndex(1, 1000, 64, 4, false), 3)
  assert.equal(dropIndex(1, -1000, 64, 4, false), 0)
  assert.equal(dropIndex(2, 70, 64, 5, true), 1)                         // RTL: finger right = lower index
  assert.equal(dropIndex(0, 70, 64, 0, false), 0)
})

test('slotWhileDragging: neighbours slide toward the vacated place', () => {
  // tile 1 of 5 hovers over slot 3
  assert.deepEqual([0, 1, 2, 3, 4].map(i => slotWhileDragging(i, 1, 3)), [0, 3, 1, 2, 4])
  // tile 3 hovers over slot 1
  assert.deepEqual([0, 1, 2, 3, 4].map(i => slotWhileDragging(i, 3, 1)), [0, 2, 3, 1, 4])
  // hovering its own slot changes nothing
  assert.deepEqual([0, 1, 2].map(i => slotWhileDragging(i, 1, 1)), [0, 1, 2])
})

test('every slot is taken exactly once while dragging (a permutation)', () => {
  for (const [from, hover] of [[0, 4], [4, 0], [2, 3], [3, 2], [1, 1]]) {
    const slots = [0, 1, 2, 3, 4].map(i => slotWhileDragging(i, from, hover)).sort()
    assert.deepEqual(slots, [0, 1, 2, 3, 4])
  }
})

test('offsetForSlot mirrors in RTL', () => {
  assert.equal(offsetForSlot(1, 3, 64, false), 128)
  assert.equal(offsetForSlot(1, 3, 64, true), -128)
  assert.equal(offsetForSlot(2, 2, 64, true), 0)
})

test('the announcement is 1-based and says whether anything moved', () => {
  assert.deepEqual(moveAnnouncement(0, 2, 5), { position: 3, of: 5, moved: true })
  assert.deepEqual(moveAnnouncement(2, 2, 5), { position: 3, of: 5, moved: false })
  assert.deepEqual(moveAnnouncement(0, 99, 5), { position: 5, of: 5, moved: true })
})


test('a grid wraps into the columns that fit, and reports its height', () => {
  assert.equal(gridColumns(360, 56, 8), 5)                 // 5·56 + 4·8 = 312 ≤ 360 < 6 columns (376)
  assert.equal(gridColumns(40, 56, 8), 1)
  assert.equal(gridColumns(0, 56, 8), 1)
  assert.equal(gridHeight(10, 5, 56, 8), 2 * 56 + 8)
  assert.equal(gridHeight(0, 5, 56, 8), 0)
  assert.equal(gridHeight(5, 5, 56, 8), 56)
})

test('slot 0 is the START of the first row: left in LTR, right in RTL', () => {
  assert.deepEqual(slotOrigin(0, 5, 56, 8, 360, false), { x: 0, y: 0 })
  assert.deepEqual(slotOrigin(0, 5, 56, 8, 360, true), { x: 304, y: 0 })
  assert.deepEqual(slotOrigin(6, 5, 56, 8, 360, false), { x: 64, y: 64 })      // second row, second column
  assert.deepEqual(slotOrigin(6, 5, 56, 8, 360, true), { x: 240, y: 64 })
})

test('slotFromPoint is the inverse of slotOrigin for every tile centre, in both directions', () => {
  for (const rtl of [false, true]) {
    for (let slot = 0; slot < 10; slot++) {
      const o = slotOrigin(slot, 5, 56, 8, 360, rtl)
      assert.equal(slotFromPoint(o.x + 28, o.y + 28, 5, 56, 8, 360, 10, rtl), slot, `slot ${slot} rtl ${rtl}`)
    }
  }
})

test('a point past the last tile or outside the grid clamps to a real slot', () => {
  assert.equal(slotFromPoint(9999, 9999, 5, 56, 8, 360, 7, false), 6)
  assert.equal(slotFromPoint(-50, -50, 5, 56, 8, 360, 7, false), 0)
  assert.equal(slotFromPoint(10, 10, 5, 56, 8, 360, 0, false), 0)
})

test('the drop marker sits in the gap before the target tile, and after the last one at the end', () => {
  const m0 = dropMarker(0, 5, 56, 8, 360, false, 4)
  assert.ok(m0.x < 0 + 1 && m0.h === 56)                                         // before tile 0 (at the very edge)
  const m2 = dropMarker(2, 5, 56, 8, 360, false, 4)
  assert.ok(m2.x > 56 && m2.x < 128)                                             // between tile 1 and tile 2
  const end = dropMarker(4, 5, 56, 8, 360, false, 4)
  assert.ok(end.x > slotOrigin(3, 5, 56, 8, 360, false).x + 56 - 1)               // after tile 3
  const r2 = dropMarker(2, 5, 56, 8, 360, true, 4)
  assert.ok(r2.x > slotOrigin(2, 5, 56, 8, 360, true).x + 56 - 1)                 // RTL: "before" is on the right of the tile
})
