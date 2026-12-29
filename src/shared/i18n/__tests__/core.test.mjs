/* The i18n core (src/shared/i18n/core): registry, digits, bidi, search folding, citation references, catalog lint.
   The numbered cases are the "Edge cases" table of the localization brief (§10).
   Arabic and Sorani strings in this file are TEST FIXTURES ONLY — invented, not reviewed, never interface copy.
   Run: npm run test:i18n */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  LOCALES, SUPPORTED, directionOf, isLocaleCode, localeFromWire, wireOf, matchLocale, isAmbiguousKurdish, resolveLocale, pickLocale,
  normalizeDigits, toDigitFamily, parseInteger,
  FSI, LRI, PDI, stripBidiOverrides, stripIsolates, sanitizeTyped, firstStrongDirection, paragraphDirections, isolate, isolateLtr, interpolate,
  fold, foldWithMap, findHighlights, matches, matchRank, snippetAround,
  parseQuranRef, formatQuranRef,
  flattenCatalog, lintCatalogs,
} from '../core/index.ts'
import { REQUIRED_FORMS, pluralCategory } from '../plural.ts'

/* ---------------- registry ---------------- */

test('registry: three languages, each with a native name in its own script, a direction and its plural forms', () => {
  assert.deepEqual([...SUPPORTED], ['en', 'ar', 'ckb'])
  assert.deepEqual(Object.keys(LOCALES), [...SUPPORTED])
  assert.equal(directionOf('en'), 'ltr')
  assert.equal(directionOf('ar'), 'rtl')
  assert.equal(directionOf('ckb'), 'rtl')
  assert.match(LOCALES.ar.nativeName, /^[\u0600-\u06FF ]+$/)
  assert.match(LOCALES.ckb.nativeName, /[\u0600-\u06FF]/)
  assert.doesNotMatch(LOCALES.ckb.nativeName, /[\u0643\u064A\u0649]/, 'the Sorani name uses ک ی, not Arabic ك ي ى')
  for (const code of SUPPORTED) {
    assert.ok(LOCALES[code].pluralCategories.includes('other'))
    assert.deepEqual(LOCALES[code].fallback.filter(f => f === code), [], 'a language never falls back to itself')
    assert.ok(!/[\u{1F1E6}-\u{1F1FF}]/u.test(LOCALES[code].nativeName), 'no flags')
  }
})

test('registry: the plural forms are the ones the app\'s plural rules produce and the ones the engine reports', () => {
  for (const code of SUPPORTED) {
    assert.deepEqual([...LOCALES[code].pluralCategories], [...REQUIRED_FORMS[code]], `${code}: registry and plural.ts disagree`)
    const engine = new Intl.PluralRules(code).resolvedOptions().pluralCategories
    assert.deepEqual([...LOCALES[code].pluralCategories].sort(), [...engine].sort(), `${code}: differs from Intl.PluralRules`)
  }
})

test('plurals — case 9: Arabic 0, 1, 2, 3, 11, 100; case 10: Sorani 1 and many', () => {
  const ar = [0, 1, 2, 3, 7, 10, 11, 99, 100, 101, 102, 103, 111].map(n => pluralCategory('ar', n))
  assert.deepEqual(ar, ['zero', 'one', 'two', 'few', 'few', 'few', 'many', 'many', 'other', 'other', 'other', 'few', 'many'])
  const rules = new Intl.PluralRules('ar')
  for (let n = 0; n <= 1200; n += 1) assert.equal(pluralCategory('ar', n), rules.select(n), `ar ${n}`)
  assert.equal(pluralCategory('ckb', 1), 'one')
  for (const n of [0, 2, 5, 11, 100]) assert.equal(pluralCategory('ckb', n), 'other')
})

test('registry: wire values round-trip', () => {
  for (const code of SUPPORTED) assert.equal(localeFromWire(wireOf(code)), code)
  assert.equal(localeFromWire('ku'), 'ckb')
  assert.equal(localeFromWire(''), null)
  assert.equal(localeFromWire('FR'), null)
  assert.equal(isLocaleCode('ckb'), true)
  assert.equal(isLocaleCode('kmr'), false)
  assert.equal(isLocaleCode('toString'), false)
})

test('device tags — case 7: "ku" alone is ambiguous and matches nothing', () => {
  assert.equal(matchLocale('ku'), null)
  assert.equal(matchLocale('ku-IQ'), null)
  assert.equal(matchLocale('ku-TR'), null)
  assert.equal(matchLocale('ku-Latn'), null)
  assert.equal(matchLocale('ku-Arab'), 'ckb')
  assert.equal(matchLocale('ku_Arab_IQ'), 'ckb')
  assert.equal(matchLocale('ckb-IQ'), 'ckb')
  assert.equal(matchLocale('ar-IQ'), 'ar')
  assert.equal(matchLocale('en_US'), 'en')
  assert.equal(matchLocale('fa-IR'), null)
  assert.equal(isAmbiguousKurdish('ku'), true)
  assert.equal(isAmbiguousKurdish('ku-IQ'), true)
  assert.equal(isAmbiguousKurdish('ku-Arab'), false)
  assert.equal(isAmbiguousKurdish('ku-Latn'), false)
  assert.equal(isAmbiguousKurdish('ckb'), false)
  assert.equal(resolveLocale(['fr-FR', 'ku', 'ar-SA']), 'ar')
  assert.equal(resolveLocale(['ku']), 'en')
  assert.equal(resolveLocale(undefined, 'ar'), 'ar')
})

test('precedence — cases 1, 2, 6: the in-app choice wins, then the account, then the device, then English', () => {
  assert.deepEqual(pickLocale({ deviceChoice: 'ckb', account: 'EN', deviceTags: ['en-US'] }), { locale: 'ckb', from: 'choice' })
  assert.deepEqual(pickLocale({ deviceChoice: 'en', account: 'AR', deviceTags: ['ar-IQ'] }), { locale: 'en', from: 'choice' })
  assert.deepEqual(pickLocale({ deviceChoice: null, account: 'KU', deviceTags: ['en-US'] }), { locale: 'ckb', from: 'account' })
  assert.deepEqual(pickLocale({ account: 'ar', deviceTags: ['en-US'] }), { locale: 'ar', from: 'account' })
  assert.deepEqual(pickLocale({ deviceTags: ['fr-FR', 'ar-EG'] }), { locale: 'ar', from: 'device' })
  assert.deepEqual(pickLocale({ deviceTags: ['ku'] }), { locale: 'en', from: 'default' })
  assert.deepEqual(pickLocale({ deviceChoice: 'xx', account: '??' }), { locale: 'en', from: 'default' })
})

/* ---------------- digits ---------------- */

test('digits — case 13: "٢٠٢٦" and "۲۰۲۶" are 2026', () => {
  assert.equal(normalizeDigits('٢٠٢٦'), '2026')
  assert.equal(normalizeDigits('۲۰۲۶'), '2026')
  assert.equal(normalizeDigits('room ٤٢, floor ۷'), 'room 42, floor 7')
  assert.equal(parseInteger('٢٠٢٦'), 2026)
  assert.equal(parseInteger('۲۰۲۶'), 2026)
  assert.equal(parseInteger(' 1,234 '), 1234)
  assert.equal(parseInteger('١٬٢٣٤'), 1234)
  assert.equal(parseInteger('12a'), null)
  assert.equal(parseInteger(''), null)
})

test('digits — case 12: display changes, the value does not', () => {
  assert.equal(toDigitFamily('2026', 'arab'), '٢٠٢٦')
  assert.equal(toDigitFamily(1234567, 'arab'), '١٢٣٤٥٦٧')
  assert.equal(toDigitFamily('٢٠٢٦', 'latn'), '2026')
  assert.equal(toDigitFamily('۲۰۲۶', 'arab'), '٢٠٢٦', 'extended digits are converted to the Arabic-Indic family, never kept')
  assert.equal(normalizeDigits(toDigitFamily('2:255-257', 'arab')), '2:255-257')
  assert.equal(toDigitFamily('v2', LOCALES.ckb.defaultDigits), 'v٢')
  assert.equal(toDigitFamily('v2', LOCALES.ar.defaultDigits), 'v2')
})

/* ---------------- bidi ---------------- */

test('bidi — case 18: override characters are stripped', () => {
  assert.equal(stripBidiOverrides('safe\u202Etxt.exe\u202C'), 'safetxt.exe')
  assert.equal(isolate('a\u202Eb'), FSI + 'ab' + PDI)
  assert.equal(sanitizeTyped('a\u200C\u200C\u200Cb\u202E'), 'a\u200Cb', 'a run of zero-width characters collapses to one; a single ZWNJ stays')
  assert.equal(sanitizeTyped('می\u200Cخوانم'), 'می\u200Cخوانم')
})

test('bidi — case 16: a post that starts with a number, then Arabic, is right-to-left', () => {
  assert.equal(firstStrongDirection('2026 — المعرفة'), 'rtl')
  assert.equal(firstStrongDirection('🙂 #1 hello'), 'ltr')
  assert.equal(firstStrongDirection('12:30 … !!!'), 'ltr')
  assert.equal(firstStrongDirection('12:30 … !!!', 'rtl'), 'rtl')
  assert.equal(firstStrongDirection('ڕووناکی'), 'rtl')
  assert.equal(firstStrongDirection('שלום'), 'rtl')
  assert.equal(firstStrongDirection(FSI + 'عربي' + PDI + ' then English'), 'ltr', 'an isolated run does not decide')
})

test('bidi — case 17: each paragraph has its own direction; an empty line keeps the one before it', () => {
  const dirs = paragraphDirections('المعرفة تنمو\n\nKnowledge grows\n\n123\nزانست')
  assert.deepEqual(dirs.map(d => d.dir), ['rtl', 'rtl', 'ltr', 'ltr', 'ltr', 'rtl'])
  assert.equal(dirs.map(d => d.text).join('\n'), 'المعرفة تنمو\n\nKnowledge grows\n\n123\nزانست')
  assert.deepEqual(paragraphDirections('', 'rtl').map(d => d.dir), ['rtl'])
})

test('bidi — case 14: a Latin name inside an Arabic sentence is isolated; numbers are not', () => {
  const out = interpolate('أعجب {{name}} بمنشورك و{{count}} آخرين', { name: 'Rojin Karim', count: 3 })
  assert.equal(out, `أعجب ${FSI}Rojin Karim${PDI} بمنشورك و3 آخرين`)
  assert.equal(interpolate('{{ name }} / {{missing}}', { name: 'x' }), `${FSI}x${PDI} / {{missing}}`)
  assert.equal(interpolate('{{toString}}', {}), '{{toString}}', 'inherited properties are not placeholders')
})

test('bidi — case 15: a link is left-to-right and the full stop stays outside it', () => {
  const out = interpolate('اقرأ المزيد على {{url}}.', { url: 'https://example.com/a?b=1' }, ['url'])
  assert.equal(out, `اقرأ المزيد على ${LRI}https://example.com/a?b=1${PDI}.`)
  assert.equal(isolateLtr('@rojin.reads'), LRI + '@rojin.reads' + PDI)
})

test('bidi: isolates exist only at render time — they are removed for copy, share, search and logs', () => {
  const shown = interpolate('{{a}} → {{b}}', { a: 'كتاب', b: 'book' })
  assert.equal(stripIsolates(shown), 'كتاب → book')
  assert.equal(stripIsolates(isolateLtr('https://example.com')), 'https://example.com')
})

/* ---------------- search folding ---------------- */

test('fold — case 20: "كتاب" finds the same word typed with Persian ک, and the range is right', () => {
  const text = 'هذا کتاب جديد'
  assert.equal(matches(text, 'كتاب', 'strict'), true)
  const [r] = findHighlights(text, 'كتاب', 'strict')
  assert.equal(text.slice(r.start, r.end), 'کتاب')
})

test('fold — case 21: a query without vowel marks finds vowelled text, and the highlight includes the marks', () => {
  const text = 'الْكِتَابُ الجديد'
  const [r] = findHighlights(text, 'الكتاب', 'strict')
  assert.equal(text.slice(r.start, r.end), 'الْكِتَابُ')
  assert.equal(findHighlights('كتـــاب', 'كتاب').length, 1, 'tatweel does not count')
})

test('fold — case 22: "روو" does not find "ڕووناکی" at the strict level and does at the loose level', () => {
  assert.equal(matches('ڕووناکی', 'روو', 'strict'), false)
  assert.equal(matches('ڕووناکی', 'روو', 'loose'), true)
  const [r] = findHighlights('ڕووناکی', 'روو', 'loose')
  assert.equal('ڕووناکی'.slice(r.start, r.end), 'ڕوو')
  assert.equal(matchRank('ڕووناکی', 'ڕوو'), 3)
  assert.equal(matchRank('ڕووناکی', 'روو'), 1)
  assert.equal(matchRank('کتاب', 'كتاب'), 2)
  assert.equal(matchRank('کتاب', 'قلم'), 0)
})

test('fold: the levels are the server\'s — Sorani letters, ة and Latin accents are distinct in strict and folded in loose', () => {
  assert.equal(fold('ڕ ڵ ێ ۆ ە ڤ ھ ة', 'strict'), 'ڕ ڵ ێ ۆ ە ڤ ھ ة')
  assert.equal(fold('ڕ ڵ ێ ۆ ە ڤ ھ ة', 'loose'), 'ر ل ی و ه ف ه ه')
  assert.equal(fold('Çiya', 'strict'), 'çiya')
  assert.equal(fold('Çiya', 'loose'), 'ciya')
  assert.equal(fold('ÎRO ŞEV', 'loose'), 'iro sev')
  assert.equal(fold('ı', 'loose'), 'i')
  assert.equal(fold('أ إ آ ٱ ى ي ك', 'strict'), 'ا ا ا ا ی ی ک')
  assert.equal(fold('٢٠٢٦ ۲۰۲۶ 2026', 'strict'), '2026 2026 2026')
  assert.equal(fold("Don't", 'strict'), 'dont')
  assert.equal(fold('ئێمە', 'loose'), fold('ئیمه', 'loose'))
})

test('fold — case 19: a ZWNJ inside a word does not break the match and stays inside the highlight', () => {
  const text = 'من می\u200Cخوانم امروز'
  const [r] = findHighlights(text, 'میخوانم')
  assert.equal(text.slice(r.start, r.end), 'می\u200Cخوانم')
  const [t] = findHighlights('کتێب\u200C و', 'کتێب', 'strict')
  assert.equal('کتێب\u200C و'.slice(t.start, t.end), 'کتێب\u200C', 'a trailing ZWNJ stays inside the highlight')
})

test('fold: ranges are in UTF-16 units of the ORIGINAL text, never split an emoji, and merge when they overlap', () => {
  const text = '👨‍👩‍👧 reading circle 📚 reading'
  const rs = findHighlights(text, 'reading')
  assert.equal(rs.length, 2)
  for (const r of rs) assert.equal(text.slice(r.start, r.end), 'reading')
  assert.deepEqual(findHighlights('aaaa', 'aa'), [{ start: 0, end: 4 }])
  assert.deepEqual(findHighlights('abc abd', 'ab abc'), [{ start: 0, end: 3 }, { start: 4, end: 6 }])
  assert.deepEqual(findHighlights('one two', 'one three'), [], 'every word must be found')
  assert.deepEqual(findHighlights('anything', '   '), [])
  const f = foldWithMap('ﬁn', 'strict')
  assert.equal(f.text, 'fin')
  assert.deepEqual([f.starts[0], f.ends[0], f.starts[1], f.ends[1]], [0, 1, 0, 1], 'both letters of a ligature map back to it')
})

test('fold — case 23: a match deep in a long text gets a snippet that still contains it', () => {
  const text = 'ا'.repeat(300) + ' الْكِتَابُ ' + 'ب'.repeat(300)
  const rs = findHighlights(text, 'الكتاب')
  const snip = snippetAround(text, rs, 20)
  assert.ok(snip.clippedStart && snip.clippedEnd)
  assert.ok(snip.text.length < 80)
  const [r] = rs
  assert.equal(snip.text.slice(r.start - snip.offset, r.end - snip.offset), 'الْكِتَابُ')
  assert.deepEqual(snippetAround('short', [], 20), { text: 'short', offset: 0, clippedStart: false, clippedEnd: false })
  const emoji = '😀'.repeat(60) + 'needle' + '😀'.repeat(60)
  const es = snippetAround(emoji, findHighlights(emoji, 'needle'), 5)
  assert.equal(es.text, '😀'.repeat(5) + 'needle' + '😀'.repeat(5))
  assert.doesNotThrow(() => encodeURIComponent(es.text), 'no lone surrogate at either cut')
})

/* ---------------- citation references ---------------- */

/* The counts here are a STAND-IN for the dataset's own table, with invented numbers, so the test proves the parser
   asks the dataset instead of knowing anything itself. */
const counts = (surah) => ({ 1: 10, 2: 50, 112: 3 })[surah]

test('citations: typed references in any digit family', () => {
  assert.deepEqual(parseQuranRef('2:25', counts), { ok: true, value: { kind: 'quran', surah: 2, from: 25, to: 25 } })
  assert.deepEqual(parseQuranRef('2:25-27', counts).value, { kind: 'quran', surah: 2, from: 25, to: 27 })
  assert.deepEqual(parseQuranRef('2:25–27', counts).value, { kind: 'quran', surah: 2, from: 25, to: 27 })
  assert.deepEqual(parseQuranRef('٢:٢٥', counts).value, { kind: 'quran', surah: 2, from: 25, to: 25 })
  assert.deepEqual(parseQuranRef('۲:۲۵', counts).value, { kind: 'quran', surah: 2, from: 25, to: 25 })
  assert.deepEqual(parseQuranRef(' 2 : 25 ', counts).value, { kind: 'quran', surah: 2, from: 25, to: 25 })
  assert.deepEqual(parseQuranRef('112', counts).value, { kind: 'quran', surah: 112, from: 1, to: 3 }, 'a bare surah is the whole surah, as long as the dataset says')
  assert.equal(formatQuranRef({ kind: 'quran', surah: 2, from: 25, to: 25 }), '2:25')
  assert.equal(formatQuranRef({ kind: 'quran', surah: 2, from: 25, to: 27 }), '2:25-27')
})

test('citations — cases 24, 25: out of range and reversed references are refused, each with its own error', () => {
  assert.deepEqual(parseQuranRef('2:51', counts), { ok: false, error: 'ayah_range' })
  assert.deepEqual(parseQuranRef('2:0', counts), { ok: false, error: 'ayah_range' })
  assert.deepEqual(parseQuranRef('2:27-25', counts), { ok: false, error: 'order' })
  assert.deepEqual(parseQuranRef('0:1', counts), { ok: false, error: 'surah_range' })
  assert.deepEqual(parseQuranRef('115:1', counts), { ok: false, error: 'surah_range' })
  assert.deepEqual(parseQuranRef('3:1', counts), { ok: false, error: 'no_data' }, 'the parser knows no verse counts of its own')
  for (const bad of ['', 'abc', '2:', ':5', '2:5-', '2:5-6-7', '2;5', '1234:1', '2:1 3:1']) {
    assert.deepEqual(parseQuranRef(bad, counts), { ok: false, error: 'format' }, JSON.stringify(bad))
  }
})

/* ---------------- catalog lint ---------------- */

test('lint: a clean set of catalogs has no findings', () => {
  const cats = {
    en: { 'a.title': 'Saved', 'a.likes_one': '{{count}} like', 'a.likes_other': '{{count}} likes', 'a.by': 'By {{name}}' },
    ar: { 'a.title': 'المحفوظات', 'a.likes_zero': 'لا إعجابات', 'a.likes_one': 'إعجاب واحد', 'a.likes_two': 'إعجابان', 'a.likes_few': '{{count}} إعجابات', 'a.likes_many': '{{count}} إعجابًا', 'a.likes_other': '{{count}} إعجاب', 'a.by': 'بواسطة {{name}}' },
    ckb: { 'a.title': 'پاشەکەوتکراوەکان', 'a.likes_one': '{{count}} پەسەند', 'a.likes_other': '{{count}} پەسەند', 'a.by': 'لەلایەن {{name}}' },
  }
  assert.deepEqual(lintCatalogs(cats), [])
})

test('lint — case 8: missing keys, missing plural forms and broken placeholders are errors', () => {
  const cats = {
    en: { 'a.title': 'Saved', 'a.likes_one': '{{count}} like', 'a.likes_other': '{{count}} likes', 'a.by': 'By {{name}}', 'a.empty': 'x' },
    ar: { 'a.likes_one': 'إعجاب', 'a.likes_other': '{{count}} إعجاب', 'a.by': 'بواسطة {{nmae}}', 'a.empty': ' ' },
    ckb: { 'a.title': 'Saved', 'a.likes': '{{count}} پەسەند', 'a.by': 'لەلایەن', 'a.empty': 'x', 'a.extra': 'زیادە' },
  }
  const found = lintCatalogs(cats)
  const has = (locale, key, re, level = 'error') => found.some(f => f.locale === locale && f.key === key && f.level === level && re.test(f.message))
  assert.ok(has('ar', 'a.title', /Missing key/))
  for (const form of ['zero', 'two', 'few', 'many']) assert.ok(has('ar', 'a.likes', new RegExp(`"${form}"`)), `ar needs ${form}`)
  assert.ok(has('ar', 'a.by', /Missing placeholder \{\{name\}\}/))
  assert.ok(has('ar', 'a.by', /Unknown placeholder \{\{nmae\}\}/))
  assert.ok(has('ar', 'a.empty', /Empty string/))
  assert.ok(has('ckb', 'a.likes', /Plural in the base language/))
  assert.ok(has('ckb', 'a.by', /Missing placeholder/))
  assert.ok(has('ckb', 'a.title', /untranslated/, 'warn'))
  assert.ok(has('ckb', 'a.extra', /not present in the base/, 'warn'))
  assert.ok(!found.some(f => f.locale === 'ar' && f.key === 'a.likes_one' && /count/.test(f.message)), 'a plural form may drop the count')
})

test('lint: look-alike letters, override characters, digits and spaces', () => {
  const cats = {
    en: { a: 'Book', b: 'Library', c: 'Year {{y}}', d: 'Name', e: 'Hi' },
    ar: { a: 'کتاب', b: 'مكتبة', c: 'سنة {{y}} ۲۰۲۶', d: 'الاسم\u202E', e: 'مرحبا  بك ' },
    ckb: { a: 'كتێب', b: 'کتێبخانە', c: 'ساڵی {{y}} ٢٠٢٦ و 2026', d: 'ناو', e: 'سڵاو' },
  }
  const found = lintCatalogs(cats)
  const has = (locale, key, re, level) => found.some(f => f.locale === locale && f.key === key && f.level === level && re.test(f.message))
  assert.ok(has('ar', 'a', /Persian or Kurdish/, 'error'))
  assert.ok(has('ckb', 'a', /Arabic ك ي ى/, 'error'))
  assert.ok(!found.some(f => f.key === 'b' && f.level === 'error'))
  assert.ok(has('ar', 'c', /Extended Arabic-Indic/, 'warn'))
  assert.ok(has('ckb', 'c', /Mixed digit families/, 'warn'))
  assert.ok(has('ar', 'd', /Bidi override/, 'error'))
  assert.ok(has('ar', 'e', /Double space/, 'warn'))
  assert.ok(has('ar', 'e', /Leading or trailing/, 'warn'))
  const allowed = lintCatalogs(cats, { allowScriptMix: new Set(['a']) })
  assert.ok(!allowed.some(f => f.key === 'a' && f.level === 'error'), 'an allow-listed key may mix scripts')
})

test('lint: nested catalogs with plural leaves flatten to key_one … key_other; single-brace placeholders are checked too', () => {
  const flat = flattenCatalog({ notif: { title: 'Hi', more: { one: '{{count}} other', other: '{{count}} others' }, deep: { x: { y: 'z' } } }, n: 3, f: () => 1 })
  assert.deepEqual(flat, { 'notif.title': 'Hi', 'notif.more_one': '{{count}} other', 'notif.more_other': '{{count}} others', 'notif.deep.x.y': 'z' })
  const found = lintCatalogs({ en: { a: 'Hello {name}' }, kmr: { a: 'Silav' } }, { pluralCategories: { kmr: ['one', 'other'] } })
  assert.ok(found.some(f => f.locale === 'kmr' && /Missing placeholder \{\{name\}\}/.test(f.message)))
})

test('lint: a key that only ENDS in a plural word is one message, not a plural group', () => {
  const cats = { en: { 'tags.too_many': 'Too many tags', 'filter.other': 'Other', 'report.reason_other': 'Another reason', 'n.left_one': '{{count}} left', 'n.left_other': '{{count}} left' },
    ar: { 'tags.too_many': 'وسوم كثيرة جدًا', 'filter.other': 'أخرى', 'report.reason_other': 'سبب آخر', 'n.left_other': '{{count}} متبقية' } }
  const found = lintCatalogs(cats)
  assert.deepEqual(found.filter(f => f.key.startsWith('tags.') || f.key.startsWith('filter.') || f.key.startsWith('report.')), [])
  assert.ok(found.some(f => f.locale === 'ar' && f.key === 'n.left' && /"few"/.test(f.message)), 'a real group is still checked')
  assert.equal(lintCatalogs({ en: { x: 'Same words {{count}}', y: '+{{count}}' }, ar: { x: 'Same words {{count}}', y: '+{{count}}' } }).filter(f => /untranslated/.test(f.message)).map(f => f.key).join(), 'x')
})
