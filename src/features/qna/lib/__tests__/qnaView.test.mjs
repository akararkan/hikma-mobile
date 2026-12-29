import test from 'node:test'
import assert from 'node:assert/strict'
import {
  COVER_RATIO, cardCoverBox, coverCropRect, coverNaturalRatio, coverNotice, canModifyQuestion,
  coverDrawable, heroRatio, isCardShaped, isolatedHandle, sortAnswers, visibleTags,
} from '../qnaView.ts'

test('card cover box is always 16:9 and whole pixels', () => {
  assert.deepEqual(cardCoverBox(320), { width: 320, height: 180 })
  assert.deepEqual(cardCoverBox(361.4), { width: 361, height: 203 })
  assert.deepEqual(cardCoverBox(-5), { width: 0, height: 0 })
})

test('natural ratio prefers the server ratio, then width/height, else null', () => {
  assert.equal(coverNaturalRatio({ aspectRatio: 1.5, width: 10, height: 10 }), 1.5)
  assert.equal(coverNaturalRatio({ width: 1200, height: 800 }), 1.5)
  assert.equal(coverNaturalRatio({ width: 0, height: 10 }), null)
  assert.equal(coverNaturalRatio(null), null)
})

test('hero ratio clamps to 1..2 and falls back to 16:9', () => {
  assert.equal(heroRatio(null), COVER_RATIO)
  assert.equal(heroRatio({ aspectRatio: 0.5 }), 1)       // tall poster
  assert.equal(heroRatio({ aspectRatio: 3 }), 2)         // panorama
  assert.equal(heroRatio({ width: 4, height: 3 }), 4 / 3)
})

test('crop rect: wide picture loses its sides, tall loses top and bottom, exact stays', () => {
  const wide = coverCropRect(3000, 1000)               // 3:1 → 16:9
  assert.equal(wide.height, 1000)
  assert.equal(wide.width, Math.round(1000 * COVER_RATIO))
  assert.equal(wide.originY, 0)
  assert.equal(wide.originX, Math.round((3000 - wide.width) / 2))

  const tall = coverCropRect(1000, 2000)               // 1:2 → 16:9
  assert.equal(tall.width, 1000)
  assert.equal(tall.height, Math.round(1000 / COVER_RATIO))
  assert.equal(tall.originX, 0)

  const exact = coverCropRect(1600, 900)
  assert.deepEqual(exact, { originX: 0, originY: 0, width: 1600, height: 900 })
})

test('crop rect: focal point nudges the window and never leaves the picture', () => {
  const left = coverCropRect(3000, 1000, COVER_RATIO, 0, 0.5)
  assert.equal(left.originX, 0)
  const right = coverCropRect(3000, 1000, COVER_RATIO, 1, 0.5)
  assert.equal(right.originX + right.width, 3000)
  const top = coverCropRect(1000, 2000, COVER_RATIO, 0.5, 0)
  assert.equal(top.originY, 0)
  for (const r of [left, right, top]) {
    assert.ok(r.originX >= 0 && r.originY >= 0)
  }
})

test('crop rect: junk input yields an empty rect, not NaN', () => {
  assert.deepEqual(coverCropRect(0, 100), { originX: 0, originY: 0, width: 0, height: 0 })
  assert.deepEqual(coverCropRect(NaN, 100), { originX: 0, originY: 0, width: 0, height: 0 })
})

test('isCardShaped tolerates tiny rounding but not a 4:3 picture', () => {
  assert.equal(isCardShaped(1600, 900), true)
  assert.equal(isCardShaped(1920, 1081), true)
  assert.equal(isCardShaped(1600, 1200), false)
})

test('answers sort: top = likes then newest; newest; oldest; stable; source untouched', () => {
  const src = [
    { id: 'a', likes: 2, createdAt: '2026-01-01T10:00:00Z' },
    { id: 'b', likes: 5, createdAt: '2026-01-01T09:00:00Z' },
    { id: 'c', likes: 5, createdAt: '2026-01-02T09:00:00Z' },
    { id: 'd', likes: 0, createdAt: null },
  ]
  const copy = JSON.stringify(src)
  assert.deepEqual(sortAnswers(src, 'top').map(x => x.id), ['b', 'c', 'a', 'd'])   // likes desc, ties oldest first
  assert.deepEqual(sortAnswers(src, 'newest').map(x => x.id), ['c', 'a', 'b', 'd'])
  assert.deepEqual(sortAnswers(src, 'oldest').map(x => x.id), ['d', 'b', 'a', 'c'])
  assert.equal(JSON.stringify(src), copy)
  // ties keep their original order
  const ties = [{ id: 'x', likes: 1 }, { id: 'y', likes: 1 }, { id: 'z', likes: 1 }]
  assert.deepEqual(sortAnswers(ties, 'top').map(t => t.id), ['x', 'y', 'z'])
})

test('no accepted tier: a flag named accepted changes nothing', () => {
  const rows = [
    { id: '1', likes: 0, createdAt: '2026-01-01T00:00:00Z', accepted: true },
    { id: '2', likes: 3, createdAt: '2026-01-02T00:00:00Z', accepted: false },
  ]
  assert.deepEqual(sortAnswers(rows, 'top').map(r => r.id), ['2', '1'])
})

test('only the owner may modify a question — never an admin; the server verdict wins', () => {
  const q = { author: 'u1' }
  assert.equal(canModifyQuestion({ id: 'u1' }, q), true)
  assert.equal(canModifyQuestion({ id: 'admin-1', role: 'ADMIN' }, q), false)
  assert.equal(canModifyQuestion(null, q), false)
  assert.equal(canModifyQuestion({ id: 'u1' }, null), false)
  assert.equal(canModifyQuestion({ id: 'u1' }, { author: 'u1', capabilities: { canEdit: false } }), false)
  assert.equal(canModifyQuestion({ id: 'other' }, { author: 'u1', capabilities: { canEdit: true } }), true)
})

test('cover notice is for the owner only (server statuses)', () => {
  assert.equal(coverNotice('PENDING_REVIEW', true), 'review')
  assert.equal(coverNotice('REJECTED', true), 'rejected')
  assert.equal(coverNotice('APPROVED', true), null)
  assert.equal(coverNotice('PENDING_REVIEW', false), null)
})

test('a cover is drawn when it has a url, or while the owner waits for review; a rejected one vanishes', () => {
  assert.equal(coverDrawable(null), false)
  assert.equal(coverDrawable({ url: 'https://x/y.webp', status: 'APPROVED' }), true)
  assert.equal(coverDrawable({ url: '', status: 'PENDING_REVIEW' }), true)
  assert.equal(coverDrawable({ url: '', status: 'REJECTED' }), false)
  assert.equal(coverDrawable({ url: '', status: null }), false)
})

test('owner id match survives number/string ids', () => {
  assert.equal(canModifyQuestion({ id: 7 }, { author: '7' }), true)
  assert.equal(canModifyQuestion({ id: '7' }, { author: '8' }), false)
})

test('gate: edit/manage a question is owner-only, admins included; capabilities win', async () => {
  const { canManageQuestion, canManageAnswer, canRemoveAnswer } = await import('../../components/gate.ts')
  const q = { id: 'q1', author: 'u1' }
  const owner = { id: 'u1', role: 'USER' }
  const admin = { id: 'a1', role: 'ADMIN' }
  const other = { id: 'u2', role: 'USER' }
  assert.equal(canManageQuestion(owner, q), true)
  assert.equal(canManageQuestion(admin, q), false)
  assert.equal(canManageQuestion(other, q), false)
  assert.equal(canManageQuestion(null, q), false)
  assert.equal(canManageQuestion(admin, { ...q, capabilities: { canEdit: false } }), false)
  // an answer can be edited only by its author; removed by its author or the question's author; never an admin
  assert.equal(canManageAnswer(owner, q, 'u2'), false)
  assert.equal(canManageAnswer(other, q, 'u2'), true)
  assert.equal(canRemoveAnswer(owner, q, 'u2'), true)
  assert.equal(canRemoveAnswer(admin, q, 'u2'), false)
})

test('visibleTags keeps one row: first N, the rest as +N, blanks ignored', () => {
  assert.deepEqual(visibleTags(['a', 'b', 'c', 'd', 'e']), { shown: ['a', 'b', 'c'], more: 2 })
  assert.deepEqual(visibleTags(['a', ' ', '', 'b']), { shown: ['a', 'b'], more: 0 })
  assert.deepEqual(visibleTags(null), { shown: [], more: 0 })
  assert.deepEqual(visibleTags(['a', 'b'], 1), { shown: ['a'], more: 1 })
})

test('isolatedHandle fences the handle in LTR isolates and never doubles the @', () => {
  assert.equal(isolatedHandle('dilan'), '\u2066@dilan\u2069')
  assert.equal(isolatedHandle('@dilan'), '\u2066@dilan\u2069')
  assert.equal(isolatedHandle(''), '')
  assert.equal(isolatedHandle(null), '')
})

