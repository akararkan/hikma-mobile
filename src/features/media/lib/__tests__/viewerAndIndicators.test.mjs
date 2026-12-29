// Media viewer + dots brief (docs/media/BRIEF.md §4–§6, §9): which media opens, where the viewer starts, and which
// indicator every layout declares. Run: node --test src/features/media/lib/__tests__/viewerAndIndicators.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { viewerSlice, indicatorItemOf, profilePhotoItem } from '../viewerItems.ts'
import { LAYOUT_INDICATORS, indicatorFor, showCounterChip, hiddenCount, COUNTER_CHIP_MIN } from '../../../../shared/lib/mediaLayoutIndicators.ts'
import { toLayoutItems } from '../layoutItems.ts'
import { resolveMediaLayout } from '../../../../shared/lib/mediaLayout.ts'

const img = (url, status = 'approved', extra = {}) => ({ type: 'IMAGE', url, status, ...extra })
const vid = (url, status = 'approved', extra = {}) => ({ type: 'VIDEO', url, status, ...extra })

test('a multi-item post opens at the tapped item, images and videos in one list', () => {
  const media = [img('a'), vid('b'), img('c')]
  assert.deepEqual(viewerSlice(media, 1), { items: media, index: 1 })
  assert.equal(viewerSlice(media, 2).index, 2)
})

test('pending, rejected, withheld, address-less and status-less items never open (fail closed)', () => {
  assert.equal(viewerSlice([img('a', 'pending')], 0), null)
  assert.equal(viewerSlice([img('a', 'rejected')], 0), null)
  assert.equal(viewerSlice([img('a', 'approved', { withheld: true })], 0), null)
  assert.equal(viewerSlice([img('', 'approved')], 0), null)
  assert.equal(viewerSlice([{ type: 'IMAGE', url: 'a' }], 0), null)          // an older server sent no status
  assert.equal(indicatorItemOf({ type: 'IMAGE', url: 'a', status: 'APPROVED' }).status, 'approved')
})

test('count says 3 but only 2 are approved: the viewer pages through the 2, starting at the tapped one', () => {
  const media = [img('a'), img('b', 'pending'), vid('c')]
  const s = viewerSlice(media, 2)
  assert.deepEqual(s.items.map(m => m.url), ['a', 'c'])
  assert.equal(s.index, 1)
  assert.equal(viewerSlice(media, 1), null)                                     // the tapped one cannot open
})

test('attachments are not media; bad taps never throw', () => {
  const media = [{ type: 'OTHER', url: 'f.pdf', status: 'approved' }, img('a')]
  assert.equal(viewerSlice(media, 0), null)
  assert.deepEqual(viewerSlice(media, 1), { items: [media[1]], index: 0 })
  assert.equal(viewerSlice(media, 9), null)
  assert.equal(viewerSlice(media, -1), null)
  assert.equal(viewerSlice(media, NaN), null)
  assert.equal(viewerSlice(null, 0), null)
  assert.equal(viewerSlice([], 0), null)
})

test('avatar / cover: a real photo opens; a monogram, default cover or withheld photo does not', () => {
  assert.deepEqual(viewerSlice([profilePhotoItem('https://x/a.jpg')], 0).index, 0)
  assert.equal(profilePhotoItem(null), null)
  assert.equal(profilePhotoItem('  '), null)
  assert.equal(profilePhotoItem('https://x/a.jpg', { withheld: true }), null)
  const p = profilePhotoItem('https://x/full.jpg', { thumb: 'https://x/small.jpg' })
  assert.equal(p.url, 'https://x/full.jpg')
  assert.equal(p.variants.thumb, 'https://x/small.jpg')
})

test('every layout the renderer can return declares an indicator (a layout with none fails here)', () => {
  const modes = new Set()
  const options = [null, 'FIT', 'FILL', 'EXPAND', 'PAN', 'SPLIT']
  const layoutModes = [null, 'SINGLE', 'CAROUSEL', 'GRID', 'MOSAIC']
  const arrangements = [null, 'COLUMNS', 'ROWS']
  for (let n = 1; n <= 10; n++) {
    const items = toLayoutItems(Array.from({ length: n }, (_, i) => ({ type: i % 3 === 2 ? 'VIDEO' : 'IMAGE', url: `u${i}`, width: i % 2 ? 1080 : 1600, height: i % 2 ? 1350 : 900 })))
    for (const option of options) for (const mode of layoutModes) for (const arrangement of arrangements) {
      const res = resolveMediaLayout(items, { option, mode, arrangement, viewportHeight: 844 }, 390)
      modes.add(res.mode)
      const kind = indicatorFor(res.mode)
      if (n >= 2) assert.notEqual(kind, 'none', `n=${n} ${option} ${mode} ${arrangement} -> ${res.mode} shows nothing`)
    }
  }
  for (const m of modes) assert.ok(m in LAYOUT_INDICATORS, m)
  assert.throws(() => indicatorFor('NEW_LAYOUT'), /declares no indicator/)
})

test('swipe layouts get dots, tile layouts get +N, a single item gets nothing', () => {
  assert.equal(LAYOUT_INDICATORS.CAROUSEL, 'dots')
  assert.equal(LAYOUT_INDICATORS.ALBUM_CAROUSEL, 'dots')
  assert.equal(LAYOUT_INDICATORS.GRID, 'plusN')
  assert.equal(LAYOUT_INDICATORS.MOSAIC, 'plusN')
  assert.equal(LAYOUT_INDICATORS.SINGLE, 'none')
})

test('the 2/5 chip is for 5 or more items only; +N counts what the tiles leave out', () => {
  assert.equal(COUNTER_CHIP_MIN, 5)
  assert.equal(showCounterChip(1), false)
  assert.equal(showCounterChip(4), false)
  assert.equal(showCounterChip(5), true)
  assert.equal(showCounterChip(NaN), false)
  assert.equal(hiddenCount(7, 4), 3)
  assert.equal(hiddenCount(3, 4), 0)
  assert.equal(hiddenCount(3, 0), 0)
})
