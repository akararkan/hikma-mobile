import test from 'node:test'
import assert from 'node:assert/strict'
import { consumedBy, remainingInsets, footerPadding, NOTHING_CONSUMED } from '../screenInsets.ts'

const phone = { top: 47, bottom: 34, left: 0, right: 0 }
const android3btn = { top: 28, bottom: 48, left: 0, right: 0 }
const landscape = { top: 0, bottom: 21, left: 47, right: 47 }

test('no edges consumes nothing and leaves the parent as it was', () => {
  assert.deepEqual(consumedBy(undefined), NOTHING_CONSUMED)
  assert.deepEqual(consumedBy([]), NOTHING_CONSUMED)
  const parent = { top: true, bottom: false, left: false, right: false }
  assert.deepEqual(consumedBy([], parent), parent)
})

test('edges accumulate through nested screens (a Screen inside a Screen does not "un-consume")', () => {
  const outer = consumedBy(['top'])
  const inner = consumedBy(['bottom'], outer)
  assert.deepEqual(inner, { top: true, bottom: true, left: false, right: false })
})

test('a Header under <Screen edges top> pads nothing, under a bare Screen it pads the status bar', () => {
  assert.equal(remainingInsets(android3btn, consumedBy(['top'])).top, 0)
  assert.equal(remainingInsets(android3btn, NOTHING_CONSUMED).top, 28)
})

test('a footer pads for the navigation bar exactly once', () => {
  assert.equal(footerPadding(android3btn, NOTHING_CONSUMED), 48)
  assert.equal(footerPadding(android3btn, consumedBy(['bottom'])), 0)
})

test('the bottom inset drops while the keyboard is open (no dead gap above the keyboard)', () => {
  assert.equal(footerPadding(phone, NOTHING_CONSUMED, true), 0)
  assert.equal(footerPadding(phone, NOTHING_CONSUMED, false), 34)
  // …but the top inset is unaffected by the keyboard
  assert.equal(remainingInsets(phone, NOTHING_CONSUMED, true).top, 47)
})

test('landscape cutout insets are honoured on the sides and consumed per side', () => {
  const r = remainingInsets(landscape, consumedBy(['left']))
  assert.equal(r.left, 0)
  assert.equal(r.right, 47)
})

test('garbage insets (NaN, negative, Infinity) never produce negative or NaN padding', () => {
  const r = remainingInsets({ top: NaN, bottom: -5, left: Infinity, right: 3 }, NOTHING_CONSUMED)
  assert.deepEqual(r, { top: 0, bottom: 0, left: 0, right: 3 })
})
