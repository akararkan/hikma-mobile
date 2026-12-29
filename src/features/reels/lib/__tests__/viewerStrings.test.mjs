// Every viewer string exists in all four languages, with the same placeholders. Run: node --test src/features/reels/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import { REEL_TEXT, REEL_ERRORS, reelErrorText, reelText, fillText } from '../viewerStrings.ts'

const holes = s => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',')

test('all four languages carry every key with the same placeholders', () => {
  const keys = Object.keys(REEL_TEXT.en)
  for (const lang of ['ar', 'ckb', 'kmr']) {
    const L = REEL_TEXT[lang]
    assert.deepEqual(Object.keys(L).sort(), [...keys].sort(), `${lang} keys`)
    for (const k of keys) {
      assert.ok(L[k] && L[k].trim(), `${lang}.${k} empty`)
      assert.equal(holes(L[k]), holes(REEL_TEXT.en[k]), `${lang}.${k} placeholders`)
    }
  }
})

test('unknown languages fall back to English; fillText fills', () => {
  assert.equal(reelText('xx').follow, 'Follow')
  assert.equal(fillText(REEL_TEXT.en.repostedBy, { handle: '@a' }), 'Reposted by @a')
})

test('server error codes localize in all four languages and fall back for unknown codes', () => {
  for (const [code, row] of Object.entries(REEL_ERRORS)) {
    for (const l of ['en', 'ar', 'ckb', 'kmr']) assert.ok(row[l] && row[l].trim(), `${code}.${l}`)
  }
  assert.equal(reelErrorText({ code: 'PIN_LIMIT' }, 'en', 'x'), 'You can pin up to 3 reels.')
  assert.equal(reelErrorText({ code: 'REEL_UNAVAILABLE' }, 'ckb', 'x'), 'ئەم ڕیڵە بەردەست نییە.')
  assert.equal(reelErrorText({ code: 'NOPE' }, 'ar', 'fallback'), 'fallback')
  assert.equal(reelErrorText({ code: 'NOT_COMMENT_AUTHOR' }, 'en', 'x'), 'Only the creator can do this.')
})
