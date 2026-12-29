// Reel caption text rules. Run: node --test src/features/reels/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import { splitCaption, paragraphsOf, captionNeedsMore, safeLinkUrl, drawnRun, paragraphDir, captionDir, captionPreview, isTagLine, isCreditLine } from '../captionText.ts'

const kinds = s => splitCaption(s).map(x => x.kind + ':' + x.value)

test('tags, mentions and links become tappable segments; the rest is text', () => {
  assert.deepEqual(kinds('Hello #world and @sara.k see https://nibras.app/x'), [
    'text:Hello ', 'tag:world', 'text: and ', 'mention:sara.k', 'text: see ', 'link:https://nibras.app/x',
  ])
})

test('Arabic, Sorani and Kurmanji tags are not cut mid-word; ZWNJ stays inside the tag', () => {
  assert.deepEqual(kinds('#نبراس_العلم'), ['tag:نبراس_العلم'])
  assert.deepEqual(kinds('#ڕێزلێنان و #ئاگاداری'), ['tag:ڕێزلێنان', 'text: و ', 'tag:ئاگاداری'])
  assert.deepEqual(kinds('#çand û #şano'), ['tag:çand', 'text: û ', 'tag:şano'])
  assert.deepEqual(kinds('#می‌خوانم'), ['tag:می‌خوانم'])
  assert.deepEqual(kinds('＃تاگ'), ['tag:تاگ'])
})

test('an e-mail address is not a mention; a lone # or @ is text', () => {
  assert.deepEqual(kinds('write to sara@nibras.app'), ['text:write to sara@nibras.app'])
  assert.deepEqual(kinds('# alone and @ alone'), ['text:# alone and @ alone'])
  assert.deepEqual(kinds('@a'), ['text:@a'])
})

test('trailing punctuation is not part of a link', () => {
  assert.deepEqual(kinds('(see https://a.b/c).'), ['text:(see ', 'link:https://a.b/c', 'text:).'])
  assert.deepEqual(kinds('https://a.b/c، وبعد'), ['link:https://a.b/c', 'text:، وبعد'])
})

test('paragraphs: one per line, blank runs collapse, ends are trimmed', () => {
  assert.deepEqual(paragraphsOf('a\n\n\n\nb  \r\nc'), ['a', '', 'b', 'c'])
  assert.deepEqual(paragraphsOf('\n\nhello\n\n'), ['hello'])
  assert.deepEqual(paragraphsOf(null), [])
  assert.deepEqual(paragraphsOf('مرحبا\nHello'), ['مرحبا', 'Hello'])
})

test('See more: measured lines decide; the heuristic only covers the unmeasured moment', () => {
  assert.equal(captionNeedsMore(3, 'x'), true)
  assert.equal(captionNeedsMore(2, 'x'.repeat(500)), false, 'measured as two lines: no See more even if long')
  assert.equal(captionNeedsMore(1, 'short'), false)
  assert.equal(captionNeedsMore(null, 'short'), false)
  assert.equal(captionNeedsMore(null, 'x'.repeat(120)), true)
  assert.equal(captionNeedsMore(null, 'a\nb\nc'), true, 'three hard lines')
  assert.equal(captionNeedsMore(null, '   '), false)
  assert.equal(captionNeedsMore(null, undefined), false)
  assert.equal(captionNeedsMore(2, 'x', 1), true, 'a custom collapsed height')
})

test('links open only when they are plain http(s)', () => {
  assert.equal(safeLinkUrl('https://nibras.app/a?b=1'), 'https://nibras.app/a?b=1')
  assert.equal(safeLinkUrl('http://example.com'), 'http://example.com/')
  assert.equal(safeLinkUrl('javascript:alert(1)'), null)
  assert.equal(safeLinkUrl('file:///etc/passwd'), null)
  assert.equal(safeLinkUrl('tel:+9647700000000'), null)
  assert.equal(safeLinkUrl('https://a b'), null)
  assert.equal(safeLinkUrl(''), null)
  assert.equal(safeLinkUrl(null), null)
})

test('tappable runs are drawn in bidi isolates: links and mentions left-to-right, tags by their own first letter', () => {
  const drawn = s => splitCaption(s).map(drawnRun)
  assert.deepEqual(drawn('#usul و @sara.k'), ['\u2068#usul\u2069', ' و ', '\u2066@sara.k\u2069'])
  assert.deepEqual(drawn('see https://nibras.app/x.'), ['see ', '\u2066https://nibras.app/x\u2069', '.'])
  assert.deepEqual(drawn('#نبراس'), ['\u2068#نبراس\u2069'])
  assert.equal(drawn('plain words').join(''), 'plain words')
})

test('a paragraph takes the direction of its first strong letter; tags-only lines follow the caption', () => {
  assert.equal(paragraphDir('بۆچی بنەمای «یەقین»', 'ltr'), 'rtl')
  assert.equal(paragraphDir('Why "certainty" matters', 'rtl'), 'ltr')
  assert.equal(paragraphDir('#نبراس welcome back', 'rtl'), 'ltr')
  assert.equal(paragraphDir('«٣» — 2026', 'rtl'), 'rtl')
  assert.equal(paragraphDir('#usul #fiqh', 'rtl'), 'rtl')
  assert.equal(paragraphDir('#usul @sara.k https://nibras.app', 'ltr'), 'ltr')
  assert.equal(paragraphDir('', 'rtl'), 'rtl')
  assert.equal(captionDir('#usul\n\nبۆچی بنەمای «یەقین»\n#usul #fiqh', 'ltr'), 'rtl')
  assert.equal(captionDir('Why "certainty"\n#usul', 'rtl'), 'ltr')
  assert.equal(captionDir('#usul #fiqh', 'rtl'), 'rtl')
  assert.equal(captionDir('', 'ltr'), 'ltr')
})

test('captionPreview: the paragraphs run together on one line, blank lines dropped', () => {
  assert.equal(captionPreview('Bosanska kafa.\n\n#BosanskaKafa #Mostar\nVideo: Minja · CC BY-SA 4.0'), 'Bosanska kafa. #BosanskaKafa #Mostar Video: Minja · CC BY-SA 4.0')
  assert.equal(captionPreview(''), '')
  assert.equal(captionPreview(null), '')
})

test('isTagLine: only tags and mentions', () => {
  assert.equal(isTagLine('#BosanskaKafa #Mostar'), true)
  assert.equal(isTagLine('#usul @karwan.ali'), true)
  assert.equal(isTagLine('#فقه #usul'), true)
  assert.equal(isTagLine('Coffee in #Mostar'), false)
  assert.equal(isTagLine(''), false)
})

test('isCreditLine: attribution and licence lines', () => {
  assert.equal(isCreditLine('Video: Minja Klarić · CC BY-SA 4.0 · Wikimedia Commons'), true)
  assert.equal(isCreditLine('Photo: Ali Demir'), true)
  assert.equal(isCreditLine('Music © 2026 Example'), true)
  assert.equal(isCreditLine('Bolji početak dana ne postoji.'), false)
  assert.equal(isCreditLine('The video shows the bridge'), false)
  assert.equal(isCreditLine(''), false)
})
