// Run: node --test src/features/media/lib/__tests__/layoutItems.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  toLayoutItem, optionsFromServer, initialChoice, reconcileChoice, sanitizeFits, choiceToOptions, applyChoice,
  publishLayout, isCustomised, moveItem, variantUseFor, cellLabel, tilePosition,
} from '../layoutItems.ts'
import { resolveMediaLayout } from '../../../../shared/lib/mediaLayout.ts'

const img = (w, h, extra = {}) => ({ type: 'IMAGE', url: 'u', width: w, height: h, ...extra })
const vid = (w, h, extra = {}) => ({ type: 'VIDEO', url: 'u', width: w, height: h, ...extra })

test('media becomes layout input; the server aspectRatio fills a missing size', () => {
  assert.deepEqual(toLayoutItem(img(1080, 1920, { fitMode: 'FILL', focal: { x: 0.2, y: 0.4 } })),
    { kind: 'IMAGE', width: 1080, height: 1920, orientation: null, fitMode: 'FILL', focal: { x: 0.2, y: 0.4 }, durationMs: null })
  const a = toLayoutItem({ type: 'IMAGE', aspectRatio: 0.8 })
  assert.equal(a.width / a.height, 0.8)
  assert.equal(toLayoutItem(vid(1, 1, { durationSeconds: 14.2 })).durationMs, 14200)
  assert.equal(toLayoutItem(vid(1, 1, { durationMs: 500, durationSeconds: 9 })).durationMs, 500)
  assert.equal(toLayoutItem({ type: 'OTHER' }).kind, 'IMAGE')
})

test('the server layout block maps to function options; garbage is ignored', () => {
  assert.deepEqual(optionsFromServer({ mode: 'grid', frameMode: 'tallest' }), { mode: 'GRID', frameMode: 'TALLEST' })
  assert.deepEqual(optionsFromServer({ mode: 'SINGLE' }), { mode: null, frameMode: null })
  assert.deepEqual(optionsFromServer(null), { mode: null, frameMode: null })
})

test('defaults: single / carousel + FIRST + Fit + centred focal', () => {
  assert.equal(initialChoice([img(1, 1)]).mode, 'SINGLE')
  const c = initialChoice([img(1, 1), img(1, 2)])
  assert.equal(c.mode, 'CAROUSEL')
  assert.equal(c.frameMode, 'FIRST')
  assert.deepEqual(c.items, [{ fitMode: 'FIT', focal: { x: 0.5, y: 0.5 } }, { fitMode: 'FIT', focal: { x: 0.5, y: 0.5 } }])
  const edit = initialChoice([img(1, 1, { fitMode: 'FILL', focal: { x: 0.1, y: 0.9 } }), img(1, 1)], { mode: 'GRID', frameMode: 'SQUARE' })
  assert.equal(edit.mode, 'GRID')
  assert.equal(edit.frameMode, 'SQUARE')
  assert.deepEqual(edit.items[0], { fitMode: 'FILL', focal: { x: 0.1, y: 0.9 } })
})

test('the choice follows the item list: removing, adding and mode limits', () => {
  const five = Array.from({ length: 5 }, () => img(1, 1))
  let c = reconcileChoice({ ...initialChoice(five), mode: 'MOSAIC' }, five)
  assert.equal(c.mode, 'MOSAIC')
  c = reconcileChoice(c, five.slice(0, 4))
  assert.equal(c.mode, 'GRID')
  assert.equal(c.items.length, 4)
  c = reconcileChoice(c, five)
  assert.equal(c.mode, 'MOSAIC', 'a fifth item moves GRID to MOSAIC (the 5+ layout)')
  c = reconcileChoice({ ...c, mode: 'GRID' }, [img(1, 1)])
  assert.equal(c.mode, 'SINGLE')
  c = reconcileChoice(c, five.slice(0, 2))
  assert.equal(c.mode, 'CAROUSEL')
})

test('per-item fits that no longer make sense fall back to FIT (§8.11)', () => {
  const tall = img(1080, 1920)
  let c = { ...initialChoice([tall]), items: [{ fitMode: 'EXPAND', focal: { x: 0.5, y: 0.5 } }] }
  assert.equal(sanitizeFits(c, [tall]).items[0].fitMode, 'EXPAND')
  assert.equal(sanitizeFits(c, [img(1000, 1000)]).items[0].fitMode, 'FIT')       // now inside the range
  assert.equal(sanitizeFits(c, [vid(1080, 1920)]).items[0].fitMode, 'FIT')       // a video cannot expand
  c = { ...initialChoice([tall, tall]), items: [{ fitMode: 'EXPAND', focal: { x: 0.5, y: 0.5 } }, { fitMode: 'FILL', focal: { x: 0.5, y: 0.5 } }] }
  assert.deepEqual(sanitizeFits(c, [tall, tall]).items.map(i => i.fitMode), ['FIT', 'FILL'])
})

test('the same choice drives the preview and the publish payload', () => {
  const media = [img(1080, 1920), img(1000, 1000)]
  const choice = { ...initialChoice(media), mode: 'GRID', items: [{ fitMode: 'FILL', focal: { x: 0.4, y: 0.5 } }, { fitMode: 'FIT', focal: { x: 0.5, y: 0.5 } }] }
  assert.deepEqual(choiceToOptions(choice, { viewportHeight: 844 }), { viewportHeight: 844, mode: 'GRID', frameMode: 'FIRST', option: null })
  assert.deepEqual(publishLayout(choice), {
    layout: { mode: 'GRID', frameMode: 'FIRST' },
    items: [{ fitMode: 'FILL', focal: { x: 0.4, y: 0.5 } }, { fitMode: 'FIT', focal: { x: 0.5, y: 0.5 } }],
  })
  const r = resolveMediaLayout(applyChoice(media, choice), choiceToOptions(choice), 390)
  assert.equal(r.mode, 'GRID')
  assert.equal(r.cells[0].fit, 'FILL')
})

test('a lone item sends its option; SPLIT is never stored as a fit', () => {
  const media = [img(1080, 1920)]
  const choice = { ...initialChoice(media), items: [{ fitMode: 'SPLIT', focal: { x: 0.5, y: 0.5 } }] }
  assert.equal(choiceToOptions(choice).option, 'SPLIT')
  assert.equal(publishLayout(choice).items[0].fitMode, 'FIT')
  assert.equal(publishLayout(choice).layout.mode, 'SINGLE')
  const r = resolveMediaLayout(applyChoice(media, choice), choiceToOptions(choice), 390)
  assert.equal(r.option, 'SPLIT')
})

test('Reset is offered only when something was changed', () => {
  const media = [img(1080, 1920), img(1000, 1000)]
  const base = initialChoice(media)
  assert.equal(isCustomised(base, media), false)
  assert.equal(isCustomised({ ...base, mode: 'GRID' }, media), true)
  assert.equal(isCustomised({ ...base, frameMode: 'SQUARE' }, media), true)
  assert.equal(isCustomised({ ...base, items: [{ ...base.items[0], fitMode: 'FILL' }, base.items[1]] }, media), true)
  assert.equal(isCustomised({ ...base, items: [{ ...base.items[0], focal: { x: 0.2, y: 0.5 } }, base.items[1]] }, media), true)
})

test('reordering moves the cover and keeps the others in order (§8.12)', () => {
  assert.deepEqual(moveItem(['a', 'b', 'c', 'd'], 2, 0), ['c', 'a', 'b', 'd'])
  assert.deepEqual(moveItem(['a', 'b', 'c'], 0, 9), ['b', 'c', 'a'])
  assert.deepEqual(moveItem(['a', 'b'], 5, 0), ['a', 'b'])
})

test('a cell only fetches the rendition it can show', () => {
  assert.equal(variantUseFor(150), 'thumb')
  assert.equal(variantUseFor(300), 'thumb')
  assert.equal(variantUseFor(390 * 1.5), 'feed')     // a 1.5x phone card (585 px)
  assert.equal(variantUseFor(390 * 2), 'large')      // a 2x phone card (780 px) is sharper from the large file
  assert.equal(variantUseFor(390 * 3), 'full')       // a 3x phone card
  assert.equal(variantUseFor(2000), 'full')
  assert.equal(variantUseFor(0), 'feed')
})

test('accessibility label: the alt text, else a plain description', () => {
  const w = { photo: 'Photo', video: 'Video', of: 'of' }
  assert.equal(cellLabel(img(1, 1, { alt: 'A sunset' }), 0, 3, w), 'A sunset')
  assert.equal(cellLabel(img(1, 1), 1, 3, w), 'Photo 2 of 3')
  assert.equal(cellLabel(vid(1, 1), 0, 1, w), 'Video')
})

test('a grid tile anchors on the author\'s focal point (the post itself is never cropped)', () => {
  const tall = { width: 1080, height: 1920 }                                       // 9:16 into a 3:4 tile: only vertical room
  assert.deepEqual(tilePosition({ ...tall, focal: { x: 0.5, y: 0 } }, 150, 200), { left: '50%', top: '0%' })
  assert.deepEqual(tilePosition({ ...tall, focal: { x: 0.5, y: 1 } }, 150, 200), { left: '50%', top: '100%' })
  assert.deepEqual(tilePosition({ ...tall, focal: { x: 0.5, y: 0.5 } }, 150, 200), { left: '50%', top: '50%' })
  const wide = { width: 2000, height: 1000 }                                       // 2:1 into a 3:4 tile: only horizontal room
  assert.equal(tilePosition({ ...wide, focal: { x: 0, y: 0.5 } }, 150, 200).left, '0%')
  assert.equal(tilePosition({ ...wide, focal: { x: 1, y: 0.5 } }, 150, 200).left, '100%')
  assert.equal(tilePosition({ ...tall }, 150, 200), null, 'no focal → centre crop, as before')
  assert.equal(tilePosition({ focal: { x: 0, y: 0 } }, 150, 200), null, 'no size → nothing to compute')
  assert.equal(tilePosition(null, 150, 200), null)
})

test('a tile arrangement (COLUMNS / ROWS) rides from the server, through the choice, into the publish payload', () => {
  const media = [img(1200, 900), img(1200, 900), img(1200, 900)]
  assert.equal(optionsFromServer({ mode: 'GRID', frameMode: 'FIRST', arrangement: 'rows' }).arrangement, 'ROWS')
  assert.equal(optionsFromServer({ mode: 'GRID', arrangement: 'DIAGONAL' }).arrangement, undefined)
  const choice = initialChoice(media, { mode: 'GRID', frameMode: 'FIRST', arrangement: 'ROWS' })
  assert.equal(choice.arrangement, 'ROWS')
  assert.equal(choiceToOptions(choice).arrangement, 'ROWS')
  assert.deepEqual(publishLayout(choice).layout, { mode: 'GRID', frameMode: 'FIRST', arrangement: 'ROWS' })
  assert.equal(resolveMediaLayout(applyChoice(media, choice), choiceToOptions(choice), 390).cells[0].rect.width, 390)
  // A carousel or a single item never carries one; changing it counts as a customisation.
  assert.equal(publishLayout({ ...choice, mode: 'CAROUSEL' }).layout.arrangement, undefined)
  assert.equal(choiceToOptions({ ...choice, items: [choice.items[0]] }).arrangement, undefined)
  assert.equal(isCustomised({ ...initialChoice(media), mode: 'GRID' }, media), true)
  assert.equal(isCustomised({ ...initialChoice(media), arrangement: 'COLUMNS' }, media), true)
})
