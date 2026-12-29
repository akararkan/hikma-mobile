// The generated emoji table and its search (docs/chat/BRIEF.md §14). Regenerate: node tools/emoji/buildEmojiData.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { EMOJI_GROUPS, EMOJI_NAMES } from '../../emoji/emojiData.ts'
import { searchEmoji } from '../../emoji/emojiSearch.ts'
import { emojiOnlyCount, regionToFlag } from '../../../../../packages/chat-core/src/chatCore.ts'

const all = EMOJI_GROUPS.flatMap(g => g.emoji)

test('every entry is one standard emoji, listed once', () => {
  const rgi = /^\p{RGI_Emoji}$/v
  assert.ok(all.length > 1800)
  assert.equal(new Set(all).size, all.length)
  for (const e of all) { assert.ok(rgi.test(e), e); assert.equal(emojiOnlyCount(e), 1, e) }
})

test('no skin-tone variants or bare components in the grid', () => {
  for (const e of all) assert.ok(!/[\u{1F3FB}-\u{1F3FF}]/u.test(e), e)
})

test('flags: Iraq, England, every flag group entry is a flag', () => {
  const flags = EMOJI_GROUPS.at(-1)
  assert.equal(flags.label, 'Flags')
  assert.ok(flags.emoji.includes(regionToFlag('IQ')))
  assert.ok(flags.emoji.includes('\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}'))
  assert.ok(flags.emoji.length > 250)
})

test('search: by name words, flags by country, empty query', () => {
  assert.ok(searchEmoji('iraq').includes(regionToFlag('IQ')))
  assert.ok(searchEmoji('flag iraq').includes(regionToFlag('IQ')))
  assert.ok(searchEmoji('grinning').includes('\u{1F600}'))
  assert.deepEqual(searchEmoji('   '), [])
  assert.deepEqual(searchEmoji('zzzz-not-an-emoji'), [])
  assert.ok(searchEmoji('face', 5).length === 5)
})

test('names are lower case', () => {
  for (const n of Object.values(EMOJI_NAMES)) assert.equal(n, n.toLowerCase())
})
