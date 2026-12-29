// CLDR plural categories + counted search strings. Run: node --test src/features/search/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import { pluralCategory, pluralize } from '../../../../shared/lib/plural.ts'
import { PLURAL_STRINGS, countForms } from '../strings.ts'

test('Arabic: zero / one / two / few / many / other per CLDR', () => {
  const cat = n => pluralCategory('ar', n)
  assert.equal(cat(0), 'zero'); assert.equal(cat(1), 'one'); assert.equal(cat(2), 'two')
  for (const n of [3, 7, 10, 103, 1010]) assert.equal(cat(n), 'few', String(n))
  for (const n of [11, 26, 99, 111, 1099]) assert.equal(cat(n), 'many', String(n))
  for (const n of [100, 101, 102, 200, 1000, 1.5]) assert.equal(cat(n), 'other', String(n))
})

test('Sorani, Kurmanji and English: one / other; non-integers are other', () => {
  for (const l of ['ckb', 'kmr', 'en', undefined]) {
    assert.equal(pluralCategory(l, 1), 'one'); assert.equal(pluralCategory(l, 0), 'other')
    assert.equal(pluralCategory(l, 2), 'other'); assert.equal(pluralCategory(l, 1.5), 'other')
  }
  assert.equal(pluralCategory('en', NaN), 'other')
})

test('pluralize picks the form and fills {count} with the display value', () => {
  assert.equal(pluralize('en', 1, countForms('en', 'tag.page.posts')), '1 post')
  assert.equal(pluralize('en', 12400, countForms('en', 'tag.page.posts'), '12.4K'), '12.4K posts')
  assert.equal(pluralize('ar', 0, countForms('ar', 'tag.page.posts')), 'لا منشورات')
  assert.equal(pluralize('ar', 2, countForms('ar', 'tag.page.posts')), 'منشوران')
  assert.equal(pluralize('ar', 5, countForms('ar', 'tag.page.posts'), '٥'), '٥ منشورات')
  assert.equal(pluralize('ar', 0.5, countForms('ar', 'tag.page.posts'), '12٫4 ألف'), '12٫4 ألف منشور')
  assert.equal(pluralize('ckb', 3, { other: '{count} x' }), '3 x', 'a missing category falls back to other')
})

test('every counted string has English one + other and an other form in each language row', () => {
  for (const [key, row] of Object.entries(PLURAL_STRINGS)) {
    assert.ok(row.en.one && row.en.other, key)
    for (const forms of Object.values(row)) assert.ok(forms.other, key)
  }
})
