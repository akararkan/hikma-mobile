// Explore: mosaic planner, tile mapping, chips, impressions, labels. Run: npm run test:explore
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ALL_CHIP, FEATURE_WINDOW, ImpressionTracker, SECTION_PLAN, blockHeight, buildChips, cellSize, composeRows,
  discoveryFromStory, mergeTiles, usefulTag, pickFeatured, planBlocks, resolveChip, tileFromReel, tileFromStory, tileFromTagContent, tileLabel,
} from '../explorePlan.ts'

const abs = u => (u ? `https://cdn.test${u}` : null)
const tile = (i, o = {}) => ({
  key: `POST:${i}`, id: String(i), contentType: 'POST', path: `/posts/${i}`, imageUrl: `https://cdn.test/${i}.jpg`,
  thumbhash: null, blurhash: null, dominantColor: null, focal: null, width: 1000, height: 1000,
  isVideo: false, multi: 1, durationMs: null, previewUrl: null, views: 0, authorId: 'u', authorHandle: 'sara',
  caption: '', alt: '', ...o,
})
const many = n => Array.from({ length: n }, (_, i) => tile(i))

/* ---------- planner ---------- */

test('planner: the block pattern is feature(start) → triple → feature(end) → triple', () => {
  const { blocks, pending } = planBlocks(many(12), true)
  assert.deepEqual(blocks.map(b => b.kind), ['FEATURE_START', 'TRIPLE', 'FEATURE_END', 'TRIPLE'])
  assert.equal(pending.length, 0)
  assert.equal(blocks.reduce((n, b) => n + b.tiles.length, 0), 12)
})

test('planner: every tile is placed exactly once, in order apart from the featured pick', () => {
  const tiles = many(20)
  const { blocks } = planBlocks(tiles, true)
  const ids = blocks.flatMap(b => b.tiles.map(t => t.key))
  assert.equal(new Set(ids).size, 20)
  assert.deepEqual(new Set(ids), new Set(tiles.map(t => t.key)))
})

test('planner: a video inside the window takes the big slot; otherwise the first tile does', () => {
  const tiles = many(10)
  tiles[3] = tile(3, { isVideo: true, previewUrl: 'x' })
  let { blocks } = planBlocks(tiles, true)
  assert.equal(blocks[0].tiles[0].key, 'POST:3')
  assert.equal(blocks[0].tiles.length, 3)
  ;({ blocks } = planBlocks(many(10), true))
  assert.equal(blocks[0].tiles[0].key, 'POST:0')
})

test('planner: a video OUTSIDE the lookahead window does not jump the queue', () => {
  const tiles = many(10)
  tiles[FEATURE_WINDOW + 1] = tile(99, { isVideo: true })
  const { blocks } = planBlocks(tiles, true)
  assert.equal(blocks[0].tiles[0].key, 'POST:0')
})

test('planner: stable under pagination — appending a page never re-deals existing blocks', () => {
  const first = many(18)
  first[4] = tile(4, { isVideo: true })
  const a = planBlocks(first, false)
  const more = [...first, ...Array.from({ length: 12 }, (_, i) => tile(100 + i, { isVideo: i % 4 === 0 }))]
  const b = planBlocks(more, false)
  assert.ok(a.blocks.length > 0)
  a.blocks.forEach((blk, i) => {
    assert.deepEqual(b.blocks[i].tiles.map(t => t.key), blk.tiles.map(t => t.key), `block ${i}`)
    assert.equal(b.blocks[i].kind, blk.kind)
  })
})

test('planner: while more pages are coming, fewer than a window of tiles stay pending (no short row)', () => {
  const { blocks, pending } = planBlocks(many(FEATURE_WINDOW - 1), false)
  assert.equal(blocks.length, 0)
  assert.equal(pending.length, FEATURE_WINDOW - 1)
})

test('planner: once final, a short remainder becomes a PARTIAL row', () => {
  const { blocks, pending } = planBlocks(many(8), true)
  assert.equal(pending.length, 0)
  assert.equal(blocks.at(-1).kind, 'PARTIAL')
  assert.equal(blocks.at(-1).tiles.length, 2)
  assert.equal(planBlocks([], true).blocks.length, 0)
})

test('planner: is deterministic', () => {
  const t = many(25); t[7] = tile(7, { isVideo: true })
  assert.deepEqual(planBlocks(t, true), planBlocks(t.slice(), true))
})

/* ---------- heights ---------- */

test('heights: cells are square, a feature block is two cells and a gap tall, widths always fit', () => {
  for (const w of [320, 360, 390, 430, 768, 1024]) {
    const g = 2
    const c = cellSize(w, g)
    assert.ok(Math.abs(c * 3 + g * 2 - w) < 1e-9, `fills the width exactly at ${w}`)
    assert.equal(blockHeight('TRIPLE', w, g), c)
    assert.equal(blockHeight('PARTIAL', w, g), c)
    assert.equal(blockHeight('FEATURE_START', w, g), c * 2 + g)
    assert.equal(blockHeight('FEATURE_END', w, g), c * 2 + g)
  }
})

/* ---------- rows ---------- */

test('rows: sections land after their block counts, in order, and the directory closes the list', () => {
  const { blocks } = planBlocks(many(60), true)
  const rows = composeRows(blocks)
  const sections = rows.filter(r => r.type === 'section').map(r => r.section)
  assert.deepEqual(sections, ['trending', 'people', 'reels', 'discovery', 'directory'])
  assert.equal(rows.at(-1).section, 'directory')
  // trending sits right after the 2nd block
  const idx = rows.findIndex(r => r.type === 'section' && r.section === 'trending')
  assert.equal(rows.slice(0, idx).filter(r => r.type === 'block').length, 2)
})

test('rows: an empty or short grid still shows every section (nothing is dropped)', () => {
  assert.deepEqual(composeRows([]).map(r => r.section), ['trending', 'people', 'reels', 'discovery', 'directory'])
  const { blocks } = planBlocks(many(6), true)
  const sections = composeRows(blocks).filter(r => r.type === 'section').map(r => r.section)
  assert.deepEqual(sections, ['trending', 'people', 'reels', 'discovery', 'directory'])
})

test('rows: sections can be switched off and keys are unique', () => {
  const { blocks } = planBlocks(many(30), true)
  const rows = composeRows(blocks, { sections: new Set(['trending', 'directory']) })
  assert.deepEqual(rows.filter(r => r.type === 'section').map(r => r.section), ['trending', 'directory'])
  assert.equal(new Set(rows.map(r => r.key)).size, rows.length)
  assert.equal(SECTION_PLAN.length, 4)
})

/* ---------- tile mapping ---------- */

const story = (post, kind) => ({ storyId: 's', kind, post })

test('tileFromStory: an image post → a photo tile with the shape fields', () => {
  const t = tileFromStory(story({
    id: 'p1', postType: 'IMAGE', entityType: 'POST', author: { id: 'u1', username: 'sara' },
    text: { preview: 'hello' }, counts: { views: 1234 },
    media: [{ type: 'IMAGE', url: '/a.jpg', width: 800, height: 1200, thumbhash: 'abc', dominantColor: '#112233', focal: { x: 0.2, y: 1.4 }, altText: 'a dog' },
            { type: 'IMAGE', url: '/b.jpg' }],
  }), abs)
  assert.equal(t.key, 'POST:p1')
  assert.equal(t.path, '/posts/p1')
  assert.equal(t.imageUrl, 'https://cdn.test/a.jpg')
  assert.equal(t.multi, 2)
  assert.equal(t.isVideo, false)
  assert.deepEqual(t.focal, { x: 0.2, y: 1 })       // clamped into 0..1
  assert.equal(t.thumbhash, 'abc')
  assert.equal(t.views, 1234)
  assert.equal(t.authorHandle, 'sara')
})

test('tileFromStory: a reel → /reels/:id with the poster as the picture and a preview source', () => {
  const t = tileFromStory(story({
    id: 'r1', postType: 'REEL', entityType: 'POST', author: { username: 'omar' }, counts: {},
    media: [{ type: 'VIDEO', url: '/v.mp4', hlsUrl: '/v.m3u8', posterUrl: '/p.jpg', durationMs: 21000 }],
  }), abs)
  assert.equal(t.path, '/reels/r1')
  assert.equal(t.contentType, 'REEL')
  assert.equal(t.imageUrl, 'https://cdn.test/p.jpg')
  assert.equal(t.previewUrl, 'https://cdn.test/v.m3u8')
  assert.equal(t.isVideo, true)
  assert.equal(t.durationMs, 21000)
})

test('tileFromStory: rejects what the grid must not show', () => {
  assert.equal(tileFromStory(null, abs), null)
  assert.equal(tileFromStory({ kind: 'REELS_UNIT' }, abs), null)
  assert.equal(tileFromStory(story({ id: 'q', entityType: 'QUESTION', media: [{ type: 'IMAGE', url: '/a.jpg' }] }), abs), null)
  assert.equal(tileFromStory(story({ id: 't', entityType: 'POST', media: [] }), abs), null)                       // text only
  assert.equal(tileFromStory(story({ id: 'v', entityType: 'POST', media: [{ type: 'VIDEO', url: '/v.mp4' }] }), abs), null) // no poster
})

test('tileFromReel / tileFromTagContent map their own shapes', () => {
  const r = tileFromReel({ reelId: 'r9', creator: { id: 'c', username: 'x' }, video: { posterUrl: '/p.jpg', durationMs: 9000, hlsUrl: '/h.m3u8' }, viewCount: 77 }, abs)
  assert.equal(r.key, 'REEL:r9'); assert.equal(r.path, '/reels/r9?src=latest'); assert.equal(r.views, 77); assert.equal(r.previewUrl, 'https://cdn.test/h.m3u8')
  assert.equal(tileFromReel({ reelId: 'r8', video: {} }, abs), null)
  const c = tileFromTagContent({ id: '5', contentType: 'REEL', thumbnailUrl: '/t.jpg', durationSec: 12, author: { handle: 'h' } }, abs)
  assert.equal(c.path, '/reels/5'); assert.equal(c.durationMs, 12000); assert.equal(c.authorHandle, 'h')
  assert.equal(tileFromTagContent({ id: '6', contentType: 'POST' }, abs), null)
})

test('mergeTiles: drops duplicate keys across pages', () => {
  const a = many(3), b = [tile(2), tile(3), tile(4)]
  assert.deepEqual(mergeTiles(a, b).map(t => t.id), ['0', '1', '2', '3', '4'])
})

test('mergeTiles: one tile per picture — a repost with the same image is dropped', () => {
  const a = [tile(1)], b = [tile(2, { imageUrl: 'https://cdn.test/1.jpg' }), tile(3), tile(4, { imageUrl: 'https://cdn.test/3.jpg' })]
  assert.deepEqual(mergeTiles(a, b).map(t => t.id), ['1', '3'])
  assert.deepEqual(mergeTiles([], [tile(5), tile(6, { imageUrl: 'https://cdn.test/5.jpg' })]).map(t => t.id), ['5'])
})

/* ---------- chips ---------- */

test('chips: All first, tags de-duplicated case-insensitively, # stripped, blanks dropped, capped', () => {
  const chips = buildChips([{ tag: 'Fiqh' }, { tag: '#fiqh' }, { tag: '' }, { tag: null }, { tag: 'تاريخ' }, { tag: 'History' }])
  assert.deepEqual(chips.map(c => c.label), ['All', '#Fiqh', '#تاريخ', '#History'])
  assert.equal(chips[0], ALL_CHIP)
  assert.equal(buildChips(Array.from({ length: 40 }, (_, i) => ({ tag: `t${i}` })), 12).length, 13)
  assert.deepEqual(buildChips(null).map(c => c.key), ['all'])
})

test('chips: the remembered selection survives only while it is still offered', () => {
  const chips = buildChips([{ tag: 'Fiqh' }, { tag: 'History' }])
  assert.equal(resolveChip('history', chips).tag, 'History')
  assert.equal(resolveChip('HISTORY', chips).tag, 'History')
  assert.equal(resolveChip('gone', chips), ALL_CHIP)
  assert.equal(resolveChip(null, chips), ALL_CHIP)
})

/* ---------- impressions ---------- */

test('impressions: qualify after one second of continuous visibility, once per key', () => {
  const tr = new ImpressionTracker(1000)
  assert.deepEqual(tr.update([{ key: 'a', position: 0 }], 0), [])
  assert.deepEqual(tr.update([{ key: 'a', position: 0 }], 900), [])
  assert.deepEqual(tr.update([{ key: 'a', position: 0 }], 1000).map(q => q.key), ['a'])
  assert.deepEqual(tr.update([{ key: 'a', position: 0 }], 5000), [])      // never twice
})

test('impressions: scrolling away resets the clock; a glance does not count', () => {
  const tr = new ImpressionTracker(1000)
  tr.update([{ key: 'a', position: 0 }], 0)
  tr.update([], 600)                                                        // left the screen
  assert.deepEqual(tr.update([{ key: 'a', position: 0 }], 900), [])        // clock restarted at 900
  assert.deepEqual(tr.update([{ key: 'a', position: 0 }], 1800), [])
  assert.deepEqual(tr.update([{ key: 'a', position: 0 }], 1900).map(q => q.key), ['a'])
})

test('impressions: reset() starts a new scroll', () => {
  const tr = new ImpressionTracker(500)
  tr.update([{ key: 'a', position: 3 }], 0); tr.update([{ key: 'a', position: 3 }], 500)
  tr.reset()
  tr.update([{ key: 'a', position: 3 }], 600)
  assert.equal(tr.update([{ key: 'a', position: 3 }], 1100)[0].position, 3)
})

/* ---------- labels & featured ---------- */

test('labels: one sentence per tile kind', () => {
  const fmt = n => (n >= 1000 ? `${Math.floor(n / 100) / 10}K` : String(n))
  assert.equal(tileLabel(tile(1, { contentType: 'REEL', isVideo: true, views: 12400, durationMs: 21000 }), fmt), 'Reel by @sara, 12.4K views, 0:21')
  assert.equal(tileLabel(tile(2, { multi: 3 }), fmt), 'Album of 3 photos by @sara')
  assert.equal(tileLabel(tile(3, { authorHandle: '', alt: 'a dog' }), fmt), 'Photo. a dog')
  assert.equal(tileLabel(tile(4, { isVideo: true }), fmt), 'Video by @sara')
})

test('featured: only the first VISIBLE feature block with a previewable video autoplays', () => {
  const t = many(12)
  t[1] = tile(1, { isVideo: true, previewUrl: 'u1' })
  t[7] = tile(7, { isVideo: true, previewUrl: 'u7' })
  const { blocks } = planBlocks(t, true)
  const ids = blocks.map(b => b.id)
  assert.equal(pickFeatured(blocks, []), null)
  assert.equal(pickFeatured(blocks, [ids[1]]), null)                                  // a triple block never autoplays
  assert.equal(pickFeatured(blocks, ids), 'POST:1')
  assert.equal(pickFeatured(blocks, [ids[2]]), 'POST:7')
  const noPreview = planBlocks(many(12).map(x => ({ ...x, isVideo: true })), true).blocks
  assert.equal(pickFeatured(noPreview, noPreview.map(b => b.id)), null)               // no preview source → still image
})

test('discoveryFromStory: research and questions become cards; everything else is skipped', () => {
  const r = discoveryFromStory(story({ id: 'r1', entityType: 'RESEARCH', text: { preview: ' On water ' }, author: { displayName: 'Sara K', username: 'sara' },
    media: [{ type: 'IMAGE', url: '/c.jpg' }], counts: { comments: 4, views: 90 } }), abs)
  assert.equal(r.kind, 'RESEARCH'); assert.equal(r.path, '/research/r1'); assert.equal(r.title, 'On water')
  assert.equal(r.cover, 'https://cdn.test/c.jpg'); assert.equal(r.comments, 4); assert.equal(r.authorName, 'Sara K')
  const q = discoveryFromStory(story({ id: 'q1', entityType: 'QUESTION', text: { preview: 'Why?' }, author: { username: 'omar' } }), abs)
  assert.equal(q.path, '/qna/q1'); assert.equal(q.cover, null); assert.equal(q.authorName, 'omar')
  assert.equal(discoveryFromStory(story({ id: 'p', entityType: 'POST', text: { preview: 'x' } }), abs), null)
  assert.equal(discoveryFromStory(story({ id: 'e', entityType: 'QUESTION', text: { preview: '  ' } }), abs), null)
  assert.equal(discoveryFromStory(null, abs), null)
})

test('impressions: restart() (screen blurred) drops dwell clocks but never re-reports what was already counted', () => {
  const tr = new ImpressionTracker(1000)
  tr.update([{ key: 'a', position: 0 }, { key: 'b', position: 1 }], 0)
  assert.deepEqual(tr.update([{ key: 'a', position: 0 }], 1000).map(q => q.key), ['a'])   // a reported
  tr.restart()
  assert.deepEqual(tr.update([{ key: 'a', position: 0 }, { key: 'b', position: 1 }], 5000), [])   // clocks restarted; a is done
  assert.deepEqual(tr.update([{ key: 'a', position: 0 }, { key: 'b', position: 1 }], 6000).map(q => q.key), ['b'])
})

test('usefulTag / buildChips: a one-character tag is junk and is not offered; two letters in any script are kept', () => {
  assert.equal(usefulTag('t'), false)
  assert.equal(usefulTag('#t'), false)
  assert.equal(usefulTag('  '), false)
  assert.equal(usefulTag(null), false)
  assert.equal(usefulTag('ai'), true)
  assert.equal(usefulTag('حج'), true)
  assert.equal(usefulTag('#news'), true)
  const chips = buildChips([{ tag: 't' }, { tag: 'news' }, { tag: '#x' }, { tag: 'حج' }])
  assert.deepEqual(chips.map(c => c.key), ['all', 'news', 'حج'])
})

test('discoveryFromStory: a "title — body" preview shows the title only', () => {
  const card = discoveryFromStory(story({ id: 'q9', entityType: 'QUESTION', text: { preview: 'Is it allowed? — I read two opinions — which one?' }, author: { username: 'omar' } }), abs)
  assert.equal(card.title, 'Is it allowed?')
})
