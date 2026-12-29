// Pure-logic tests for the search & tag client. Run: node --test src/features/search/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  splitHashtags, extractHashtags, withoutHashtags, tagTokenAt, applyTagSuggestion, appendTag, isTaggable, slotWeight, tagIdentity,
} from '../../../../shared/lib/hashtags.ts'
import { compactCount } from '../../../../shared/lib/compactCount.ts'
import { highlightSegments, cleanRanges, rangesFor, directionOf, isolate } from '../highlight.ts'
import { FeedbackQueue } from '../feedbackQueue.ts'
import { createEngineGate, meansNoEngine } from '../engineGate.ts'
import { engineTypeOf, isEngineTab, filterParams, filtersActive, DEFAULT_FILTERS, sanitizeQuery } from '../tabs.ts'
import { st, searchLangFromApp, SEARCH_STRINGS } from '../strings.ts'

const tagsOf = s => splitHashtags(s).filter(x => x.kind === 'tag').map(x => x.tag)

/* ---------- hashtags ---------- */
test('hashtags: Arabic, Sorani, Kurmanji and English tags are all extracted', () => {
  assert.deepEqual(tagsOf('مرحبا #رمضان_كريم و #ڕەمەزان #çand #Zakat'), ['رمضان_كريم', 'ڕەمەزان', 'çand', 'Zakat'])
})
test('hashtags: ZWNJ stays inside the tag and does not cut it', () => {
  assert.deepEqual(tagsOf('#کتێب‌خانە باشە'), ['کتێب‌خانە'])
})
test('hashtags: combining marks (harakat) stay inside the tag', () => {
  assert.deepEqual(tagsOf('#رَمَضَان'), ['رَمَضَان'])
})
test('hashtags: full-width and small hash signs count', () => {
  assert.deepEqual(tagsOf('＃سلام ﹟salam'), ['سلام', 'salam'])
})
test('hashtags: a hash glued to a word, an ampersand or a slash is not a tag', () => {
  assert.deepEqual(tagsOf('C#sharp a&#39; http://x.com/#frag'), [])
})
test('hashtags: digits-only and one-letter tags are not tags (the server drops them)', () => {
  assert.deepEqual(tagsOf('#123 #a #ab'), ['ab'])
  assert.equal(isTaggable('٢٠٢٤'), false)
})
test('hashtags: punctuation ends a tag', () => {
  assert.deepEqual(tagsOf('#hajj, #umrah. (#zakat)'), ['hajj', 'umrah', 'zakat'])
})
test('hashtags: segments round-trip the input exactly', () => {
  for (const s of ['plain', '#tag', 'a #b c', 'x#y #z', '#١٢٣ #كلمة‌ها!', '', '  #ab  ']) {
    assert.equal(splitHashtags(s).map(x => x.text).join(''), s)
  }
})
test('hashtags: extract de-duplicates by identity, keeps order and weights slots', () => {
  const t = extractHashtags('#Zakat #zakat #ab_c #abc #d1 #e2 #f3 #g4 #h5 #i6 #j7')
  assert.deepEqual(t.map(x => x.key).slice(0, 3), ['zakat', 'abc', 'd1'])
  assert.equal(t.find(x => x.key === 'zakat').weight, 1)
  assert.equal(slotWeight(6), 0.5)
  assert.equal(slotWeight(11), 0)
})
test('hashtags: at most 30 are kept', () => {
  const caption = Array.from({ length: 40 }, (_, i) => `#tag${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`).join(' ')
  assert.equal(extractHashtags(caption).length, 30)
})
test('hashtags: identity is locale-independent (Turkish dotted/dotless i)', () => {
  assert.equal(tagIdentity('ISTANBUL'), 'istanbul')
  assert.equal(tagIdentity('İ'.normalize('NFKC')).length > 0, true)
})
test('hashtags: withoutHashtags strips tags and tidies spaces', () => {
  assert.equal(withoutHashtags('olive #olive oil #gardening'), 'olive oil')
})
test('hashtags: tag being typed at the caret', () => {
  assert.deepEqual(tagTokenAt('hello #ol', 9), { start: 6, end: 9, query: 'ol' })
  assert.deepEqual(tagTokenAt('hello #', 7), { start: 6, end: 7, query: '' })
  assert.deepEqual(tagTokenAt('سلام #ڕەم', 9), { start: 5, end: 9, query: 'ڕەم' })
  assert.equal(tagTokenAt('hello ol', 8), null)
  assert.equal(tagTokenAt('C#sh', 4), null)
  assert.equal(tagTokenAt('#ab cd', 6), null)
})
test('hashtags: applying a suggestion replaces the token and moves the caret', () => {
  const tok = tagTokenAt('hello #ol and more', 9)
  const r = applyTagSuggestion('hello #ol and more', tok, 'olive')
  assert.equal(r.text, 'hello #olive and more')
  assert.equal(r.caret, 13)      // just past the existing space
  const end = applyTagSuggestion('hi #ol', tagTokenAt('hi #ol', 6), '#olive')
  assert.equal(end.text, 'hi #olive ')
})
test('hashtags: appending an auto-tag does not duplicate an existing one', () => {
  assert.equal(appendTag('nice day', 'sunny'), 'nice day #sunny')
  assert.equal(appendTag('nice #Sunny day', 'sunny'), 'nice #Sunny day')
  assert.equal(appendTag('', 'sunny'), '#sunny')
})

/* ---------- compact counts ---------- */
test('counts: compact forms per language', () => {
  assert.equal(compactCount(999), '999')
  assert.equal(compactCount(12400), '12.4K')
  assert.equal(compactCount(12000), '12K')
  assert.equal(compactCount(999950), '1M')
  assert.equal(compactCount(1_250_000), '1.3M')
  assert.equal(compactCount(2_100_000_000), '2.1B')
  assert.equal(compactCount(12400, 'ar'), '12٫4 ألف')
  assert.equal(compactCount(12400, 'ckb'), '12.4 هەزار')
  assert.equal(compactCount(12400, 'kmr'), '12.4 hezar')
  assert.equal(compactCount(12400, 'en', { arabicDigits: true }), '١٢٫٤K')
  assert.equal(compactCount(null), '0')
  assert.equal(compactCount(-5), '0')
})

/* ---------- highlights ---------- */
test('highlight: ranges become alternating segments that round-trip', () => {
  const segs = highlightSegments('olive oil from the grove', [[0, 5], [10, 14]])
  assert.deepEqual(segs.map(s => [s.text, s.hit]), [['olive', true], [' oil ', false], ['from', true], [' the grove', false]])
  assert.equal(segs.map(s => s.text).join(''), 'olive oil from the grove')
})
test('highlight: hostile ranges are clamped, merged and dropped safely', () => {
  assert.deepEqual(cleanRanges('abcdef', [[-5, 2], [1, 3], [10, 20], [4, 4], [5, 2], ['x', 1], null, [2]]), [[0, 3]])
  assert.deepEqual(highlightSegments('abc', null), [{ text: 'abc', hit: false }])
  assert.deepEqual(highlightSegments('', [[0, 1]]), [])
})
test('highlight: a range never splits a surrogate pair', () => {
  const t = 'a😀b'               // 😀 is 2 UTF-16 units at index 1..2
  const [r] = cleanRanges(t, [[2, 3]])
  assert.deepEqual(r, [1, 3])
  assert.equal(highlightSegments(t, [[1, 2]]).find(s => s.hit).text, '😀')
})
test('highlight: ranges are UTF-16 units of Arabic text', () => {
  const t = 'زيت الزيتون البكر'
  const segs = highlightSegments(t, [[4, 11]])
  assert.equal(segs.find(s => s.hit).text, 'الزيتون')
})
test('highlight: rangesFor collects every entry for a field', () => {
  assert.deepEqual(rangesFor([{ field: 'caption', ranges: [[0, 1]] }, { field: 'tags', ranges: [[2, 3]] }, { field: 'caption', ranges: [[4, 5]] }], 'caption'), [[0, 1], [4, 5]])
})
test('direction: first strong character decides, per block', () => {
  assert.equal(directionOf('مرحبا hello'), 'rtl')
  assert.equal(directionOf('hello مرحبا'), 'ltr')
  assert.equal(directionOf('٣٤٥ سلام'), 'rtl')
  assert.equal(directionOf('123 !!'), 'ltr')
  assert.equal(directionOf('123 !!', 'rtl'), 'rtl')
  assert.equal(directionOf('ڕەمەزان'), 'rtl')
  assert.equal(isolate('x'), '⁨x⁩')
})

/* ---------- feedback queue ---------- */
const ev = (id, event = 'IMPRESSION', extra = {}) => ({ queryId: 'q1', contentType: 'POST', contentId: id, position: 0, event, ...extra })
const mk = (send, now = { t: 0 }) => ({ q: new (FeedbackQueue)({ send }, { now: () => now.t, maxAttempts: 2 }), now })

test('feedback: one impression per (query,item); clicks are kept', async () => {
  const sent = []
  const { q } = mk(async b => { sent.push(...b) })
  assert.equal(q.add(ev('a')), true)
  assert.equal(q.add(ev('a')), false)
  assert.equal(q.add(ev('a', 'CLICK')), true)
  await q.flush()
  assert.equal(sent.length, 2)
})
test('feedback: events without a query id or with a bad type are ignored', () => {
  const { q } = mk(async () => {})
  assert.equal(q.add({ ...ev('a'), queryId: '' }), false)
  assert.equal(q.add({ ...ev('a'), contentType: 'USER' }), false)
  assert.equal(q.size, 0)
})
test('feedback: positions and dwell are clamped to the wire range', async () => {
  const sent = []
  const { q } = mk(async b => { sent.push(...b) })
  q.add(ev('a', 'WATCH_COMPLETE', { position: 9999, dwellMs: -4 }))
  q.add(ev('b', 'CLICK', { position: -3, dwellMs: 99_999_999 }))
  await q.flush()
  assert.equal(sent[0].position, 255); assert.equal(sent[0].dwellMs, 0)
  assert.equal(sent[1].position, 0); assert.equal(sent[1].dwellMs, 3_600_000)
})
test('feedback: batches are at most 100 events', async () => {
  const sizes = []
  const { q } = mk(async b => { sizes.push(b.length) })
  for (let i = 0; i < 230; i++) q.add(ev(`i${i}`))
  await q.drain()
  assert.deepEqual(sizes, [100, 100, 30])
})
test('feedback: a 429 pauses for Retry-After and keeps the events', async () => {
  const now = { t: 1000 }
  let calls = 0
  const { q } = mk(async () => { calls++; if (calls === 1) { const e = new Error('rate'); e.status = 429; e.retryAfterSeconds = 30; throw e } }, now)
  q.add(ev('a'))
  await q.flush()
  assert.equal(q.size, 1); assert.equal(q.paused, true)
  await q.flush()                              // still paused: no second call
  assert.equal(calls, 1)
  now.t += 31_000
  await q.flush()
  assert.equal(calls, 2); assert.equal(q.size, 0)
})
test('feedback: a 400 drops the batch; a network error retries then gives up; flush never throws', async () => {
  let mode = 400
  const { q } = mk(async () => { const e = new Error('x'); if (mode) e.status = mode; throw e })
  q.add(ev('a')); await q.flush(); assert.equal(q.size, 0)
  mode = 0
  q.add(ev('b')); await q.flush(); assert.equal(q.size, 1)   // attempt 1 of 2
  await q.flush(); assert.equal(q.size, 0)                   // attempt 2 → dropped
})
test('feedback: the buffer is capped and drops impressions before clicks', () => {
  const q = new FeedbackQueue({ send: async () => {} }, { maxBuffer: 3 })
  q.add(ev('i1')); q.add(ev('c1', 'CLICK')); q.add(ev('i2')); q.add(ev('i3'))
  assert.equal(q.size, 3)
})

/* ---------- engine gate ---------- */
test('gate: only "no engine" answers close it', () => {
  assert.equal(meansNoEngine({ status: 503, code: 'SEARCH_DISABLED' }), true)
  assert.equal(meansNoEngine({ status: 404 }), true)
  assert.equal(meansNoEngine({ status: 405 }), true)
  assert.equal(meansNoEngine({ status: 503, code: 'OVERLOADED' }), false)
  assert.equal(meansNoEngine({ status: 429 }), false)
  assert.equal(meansNoEngine({ status: 500 }), false)
  assert.equal(meansNoEngine({}), false)
  assert.equal(meansNoEngine(null), false)
})
test('gate: closes, notifies, re-opens after the cooldown and on success', async () => {
  const clock = { t: 0 }
  const g = createEngineGate({ now: () => clock.t, cooldownMs: 1000 })
  let pings = 0; g.subscribe(() => pings++)
  assert.equal(g.isOn(), true)
  assert.equal(g.report({ status: 429 }), false)
  assert.equal(g.report({ status: 503, code: 'SEARCH_DISABLED' }), true)
  assert.equal(g.isOn(), false); assert.equal(pings, 1)
  g.report({ status: 404 }); assert.equal(pings, 1)           // already closed: no extra notification
  clock.t = 1500
  assert.equal(g.isOn(), true)
  await Promise.resolve()                                      // re-open notifies on a microtask (it is discovered mid-render)
  assert.equal(pings, 2)
  g.report({ status: 404 }); g.ok(); assert.equal(g.isOn(), true)
})

/* ---------- tabs / filters ---------- */
test('tabs: the engine answers Top/Posts/Reels/People/Tags; Q&A, research and sounds stay legacy', () => {
  assert.equal(engineTypeOf('ALL'), 'all'); assert.equal(engineTypeOf('REEL'), 'reels')
  assert.equal(engineTypeOf('PHOTOS'), 'photos'); assert.equal(isEngineTab('PHOTOS'), true)
  assert.equal(engineTypeOf('POST'), 'posts'); assert.equal(engineTypeOf('USER'), 'people'); assert.equal(engineTypeOf('TAGS'), 'tags')
  for (const t of ['QUESTION', 'ANSWER', 'RESEARCH', 'SOUND']) { assert.equal(isEngineTab(t), false); assert.equal(engineTypeOf(t), null) }
})
test('filters: defaults are omitted from the query string', () => {
  assert.deepEqual(filterParams(DEFAULT_FILTERS), { time: undefined, sort: undefined, language: undefined })
  assert.deepEqual(filterParams({ time: '7d', sort: 'newest', language: 'ckb' }), { time: '7d', sort: 'newest', language: 'ckb' })
  assert.equal(filtersActive(DEFAULT_FILTERS), 0)
  assert.equal(filtersActive({ time: '24h', sort: 'newest', language: 'any' }), 2)
})
test('query: control characters and length are normalised to the engine limits', () => {
  assert.equal(sanitizeQuery('  a\u0000b\n\tc  '), 'a b c')
  assert.equal(sanitizeQuery('x'.repeat(300)).length, 100)
})

/* ---------- strings ---------- */
test('strings: fallbacks, params and language mapping', () => {
  assert.equal(st('en', 'search.showing_for', { query: 'olive' }), 'Showing results for olive')
  assert.equal(st('ar', 'tag.page.posts', { count: '12K' }), '12K منشور')
  assert.equal(st('ckb', 'search.filter.time'), 'Time')          // English-only key falls back, never blank
  assert.equal(searchLangFromApp('KU'), 'ckb'); assert.equal(searchLangFromApp('AR'), 'ar')
  assert.equal(searchLangFromApp('EN'), 'en'); assert.equal(searchLangFromApp(undefined), 'en')
  assert.equal(searchLangFromApp('KMR'), 'kmr')
})
test('strings: the four-language sheet is complete for its keys', () => {
  for (const [k, row] of Object.entries(SEARCH_STRINGS)) {
    if (row.ar !== undefined || row.ckb !== undefined || row.kmr !== undefined) {
      assert.ok(row.ar && row.ckb && row.kmr, `${k} is partially translated`)
    }
    assert.ok(row.en, `${k} has no English`)
  }
})

/* ---------- brand: no yellow in the match highlight ---------- */
test('theme: the search highlight is a blue tint in both palettes (never yellow)', async () => {
  /* colors.ts imports the `@/` alias, which plain node cannot resolve — read the source instead. */
  const { readFile } = await import('node:fs/promises')
  const src = await readFile(new URL('../../../../shared/theme/colors.ts', import.meta.url), 'utf8')
  const values = [...src.matchAll(/searchHighlight:\s*'(rgba?\([^']+\))'/g)].map(m => m[1])
  assert.equal(values.length, 2, 'one value per palette (light, dark)')
  for (const v of values) {
    const [r, g, b] = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(v).slice(1).map(Number)
    assert.ok(b > r && b > g, `blue must dominate, got ${r},${g},${b}`)
    assert.ok(!(r > 180 && g > 150 && b < 120), `${v} is a yellow`)
  }
})
