// UI-integrity audit regression tests (docs/ui-audit/DEFECTS.md UI-M-002/003/008).
// Run: node --test src/shared/lib/__tests__/textScript.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { isArabicScript, containsArabicScript, plainTextOf, contentDirection } from '../textScript.ts'

test('first strong character decides the script', () => {
  assert.equal(isArabicScript('کوردی ناوەندی'), true)          // Sorani
  assert.equal(isArabicScript('العربية'), true)
  assert.equal(isArabicScript('Kurmancî: çêîûş'), false)       // Kurmanji is Latin
  assert.equal(isArabicScript('12 · ڕێ'), true)                // digits are not strong
  assert.equal(isArabicScript('right-to-left · کوردی'), false) // Latin first
  assert.equal(isArabicScript(''), false)
  assert.equal(isArabicScript(null), false)
})

test('mixed runs are detected anywhere (UI-M-008)', () => {
  assert.equal(containsArabicScript('right-to-left · کوردی'), true)
  assert.equal(containsArabicScript('English only'), false)
  for (const ch of 'ڕڵێۆەڤژگپچکی') assert.equal(containsArabicScript(ch), true, ch)
})

test('plain text of composite children (UI-M-003)', () => {
  assert.equal(plainTextOf('a'), 'a')
  assert.equal(plainTextOf(12), '12')
  assert.equal(plainTextOf([3, ' ', 'وەڵام']), '3 وەڵام')
  assert.equal(plainTextOf(['x', null, false, undefined, 'y']), 'xy')
  assert.equal(plainTextOf(['x', { type: 'span' }]), null)   // nested element → unknowable
  assert.equal(plainTextOf({ type: 'span' }), null)
})

test('base direction follows content, not the interface (UI-M-002)', () => {
  assert.equal(contentDirection('translation rolls out.', 'rtl'), 'ltr')  // English sentence in a ckb UI
  assert.equal(contentDirection('سڵاو.', 'ltr'), 'rtl')                   // Kurdish quote in an English UI
  assert.equal(contentDirection('שלום', 'ltr'), 'rtl')                    // Hebrew is RTL too
  assert.equal(contentDirection('123 · 45', 'rtl'), 'rtl')               // neutral → UI direction
  assert.equal(contentDirection(null, 'rtl'), 'rtl')                     // unknowable → UI direction
})
