// SeqCursor — catch-up starts at the highest number with nothing missing below it (docs/chat/BRIEF.md §15).
import test from 'node:test'
import assert from 'node:assert/strict'
import { SeqCursor, maxSeq } from '../seqCursor.ts'

test('in-order numbers move the cursor', () => {
  const c = new SeqCursor(); c.reset(5)
  assert.equal(c.add(6), false); assert.equal(c.add(7), false)
  assert.equal(c.value, 7); assert.equal(c.hasGap, false)
})

test('a live frame past a hole does NOT move the cursor past the hole', () => {
  const c = new SeqCursor(); c.reset(7)
  assert.equal(c.add(10), true)          // 8 and 9 were lost while offline
  assert.equal(c.value, 7)               // catch-up asks for "after 7", so 8 and 9 come back
  assert.equal(c.hasGap, true)
  c.add(8); assert.equal(c.value, 8); c.add(9)
  assert.equal(c.value, 10); assert.equal(c.hasGap, false)
})

test('a catch-up page covers withheld numbers too', () => {
  const c = new SeqCursor(); c.reset(3)
  c.add(9)                               // live
  c.coverTo(8)                           // page said upToSeq=8 (5 was "deleted for me", never returned)
  assert.equal(c.value, 9); assert.equal(c.hasGap, false)
})

test('duplicates, old numbers and junk are ignored', () => {
  const c = new SeqCursor(); c.reset(4)
  for (const v of [4, 2, null, undefined, NaN, 1.5, -3, 2 ** 60]) c.add(v)
  assert.equal(c.value, 4); assert.equal(c.hasGap, false)
  c.coverTo(2); assert.equal(c.value, 4)   // never backwards
})

test('reset starts over; bad bases fall back to 0', () => {
  const c = new SeqCursor(); c.reset(4); c.add(9)
  c.reset(-1); assert.equal(c.value, 0); assert.equal(c.hasGap, false)
})

test('maxSeq reads the top number of a page', () => {
  assert.equal(maxSeq([{ seq: 3 }, { seq: null }, null, { seq: 11 }, {}]), 11)
  assert.equal(maxSeq([]), 0)
})
