// Caption expand/collapse rules. Run: node --test src/shared/lib/__tests__/captionToggle.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { captionOverflows, captionTap, captionA11y } from '../captionToggle.ts'

test('a measured caption overflows only past the clamp', () => {
  assert.equal(captionOverflows(1, 'short', 2), false)
  assert.equal(captionOverflows(2, 'x', 2), false)
  assert.equal(captionOverflows(3, 'x', 2), true)
  assert.equal(captionOverflows(5, 'x', 3), true)
  assert.equal(captionOverflows(3, 'x', 3), false)
})

test('before measuring: hard line breaks or length decide, empty never overflows', () => {
  assert.equal(captionOverflows(null, '', 2), false)
  assert.equal(captionOverflows(null, '   ', 2), false)
  assert.equal(captionOverflows(null, 'one\ntwo\nthree', 2), true)
  assert.equal(captionOverflows(null, 'one\n\n\ntwo', 2), false)
  assert.equal(captionOverflows(null, 'a'.repeat(200), 2), true)
  assert.equal(captionOverflows(null, 'a'.repeat(40), 2), false)
  assert.equal(captionOverflows(undefined, undefined, 2), false)
})

test('maxLines <= 0 means never collapse', () => {
  assert.equal(captionOverflows(99, 'x', 0), false)
})

test('Arabic-script text measures like any other (the line count decides, not the characters)', () => {
  assert.equal(captionOverflows(4, 'بسم الله الرحمن الرحيم', 2), true)
  assert.equal(captionOverflows(1, 'ئەمە دەقێکی کورتە', 2), false)
})

test('tap: a caption that fits is not a control; an overflowing one toggles', () => {
  assert.equal(captionTap(false, false), 'passthrough')
  assert.equal(captionTap(false, true), 'passthrough')
  assert.equal(captionTap(true, false), 'expand')
  assert.equal(captionTap(true, true), 'collapse')
  assert.equal(captionTap(true, true, false), 'passthrough')
})

test('accessibility: a button with the right hint and expanded state only while it is a control', () => {
  const labels = { expand: 'Expand caption', collapse: 'Collapse caption' }
  assert.deepEqual(captionA11y(false, false, labels), { role: undefined, hint: undefined, state: undefined })
  assert.deepEqual(captionA11y(true, false, labels), { role: 'button', hint: 'Expand caption', state: { expanded: false } })
  assert.deepEqual(captionA11y(true, true, labels), { role: 'button', hint: 'Collapse caption', state: { expanded: true } })
})
