// Picker exclusions (owner, 2026-12-26). Run: node --test src/features/messaging/emoji/__tests__/
import test from 'node:test'
import assert from 'node:assert/strict'
import { isExcludedEmoji } from '../excludedEmoji.ts'
import { EMOJI_GROUPS, EMOJI_NAMES } from '../emojiData.ts'

const Z = '\u200D', V = '\uFE0F'
const RAINBOW_FLAG = '\u{1F3F3}' + V + Z + '\u{1F308}'
const TRANS_FLAG = '\u{1F3F3}' + V + Z + '\u26A7' + V
const TRANS_SIGN = '\u26A7' + V
const MM_HEART = '\u{1F468}' + Z + '\u2764' + V + Z + '\u{1F468}'
const WW_KISS = '\u{1F469}' + Z + '\u2764' + V + Z + '\u{1F48B}' + Z + '\u{1F469}'
const MM_FAMILY = ['\u{1F468}', '\u{1F468}', '\u{1F466}'].join(Z)
const WW_FAMILY = ['\u{1F469}', '\u{1F469}', '\u{1F467}', '\u{1F466}'].join(Z)
const MW_HEART = '\u{1F469}' + Z + '\u2764' + V + Z + '\u{1F468}'
const MW_FAMILY = ['\u{1F468}', '\u{1F469}', '\u{1F467}'].join(Z)
const DAD_KIDS = ['\u{1F468}', '\u{1F467}', '\u{1F466}'].join(Z)

test('the flags and signs are excluded, with or without variation selectors and skin tones', () => {
  for (const s of [RAINBOW_FLAG, TRANS_FLAG, TRANS_SIGN, '\u26A7', MM_HEART, WW_KISS, MM_FAMILY, WW_FAMILY, '\u{1FAC3}',
    '\u{1F468}\u{1F3FB}' + Z + '\u2764' + V + Z + '\u{1F468}\u{1F3FF}']) {
    assert.equal(isExcludedEmoji(s), true, [...s].map(c => c.codePointAt(0).toString(16)).join(' '))
  }
})

test('ordinary emoji stay: the rainbow, other flags, a man and a woman, a parent with children, hands held', () => {
  for (const s of ['\u{1F308}', '\u{1F3F3}' + V, '\u{1F3F4}', '\u{1F1F9}\u{1F1F7}', MW_HEART, MW_FAMILY, DAD_KIDS,
    '\u{1F46D}', '\u{1F46C}', '\u{1F491}', '\u{1F48F}', '\u{1FAC4}', '\u2764' + V, '\u{1F600}']) {
    assert.equal(isExcludedEmoji(s), false, [...s].map(c => c.codePointAt(0).toString(16)).join(' '))
  }
})

test('the generated picker data holds none of them, in the grid or in search', () => {
  const grid = EMOJI_GROUPS.flatMap(g => g.emoji)
  assert.ok(grid.length > 1000)
  assert.deepEqual(grid.filter(isExcludedEmoji), [])
  assert.deepEqual(Object.keys(EMOJI_NAMES).filter(isExcludedEmoji), [])
  assert.ok(grid.includes('\u{1F308}'), 'the rainbow stays')
  assert.ok(grid.includes(MW_HEART), 'a man and a woman stay')
})
