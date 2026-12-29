/* global Buffer */
// Pure-logic tests for the chat client. Run: node --test src/features/messaging/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CHAT_LIMITS, MB, kindOfFile, checkSelection, limitMessage, voicePhase, isTooShort, slowModeLeft, extensionOf,
} from '../chatLimits.ts'
import { displayFileName, stripBidi, fileSizeLabel, fileGlyph } from '../fileDisplay.ts'
import {
  shouldSendUpdate, haversineMeters, accuracyLabel, mapsUrl, freshnessAt, agoLabel, remainingLabel, endedText,
  roundApprox, LIVE_DURATIONS, shareConfirmation, isPoorAccuracy,
} from '../liveLocation.ts'
import { decideMedia, mergeAutoDownload, downloadTypeOf } from '../autoDownload.ts'
import { decodeWaveform, base64Bytes, nextSpeed, nextUnplayed } from '../waveform.ts'
import { firstHttpUrl, hostOf } from '../linkUrl.ts'
import {
  parseSystemParams, renderSystem, pluralCategory, mentionAt, applyMention, mentionsEveryone, sendDenial, muteSummary,
} from '../groupText.ts'

/* ---------------- limits ---------------- */

test('video limit is exactly 30 MiB: 31,457,280 passes, +1 fails', () => {
  assert.equal(CHAT_LIMITS.videoBytes, 31_457_280)
  const ok = checkSelection([{ name: 'a.mp4', mimeType: 'video/mp4', size: 31_457_280, uri: 'x' }])
  assert.equal(ok.accepted.length, 1)
  const bad = checkSelection([{ name: 'a.mp4', mimeType: 'video/mp4', size: 31_457_281, uri: 'x' }])
  assert.equal(bad.accepted.length, 0)
  assert.equal(bad.problems[0].code, 'TOO_LARGE')
  assert.equal(bad.problems[0].maxBytes, 31_457_280)
  assert.match(limitMessage(bad.problems[0]), /maximum size is 30 MB/)
})

test('size limits per kind: photo 25 MB, file 50 MB', () => {
  assert.equal(checkSelection([{ name: 'p.jpg', mimeType: 'image/jpeg', size: 25 * MB, uri: 'x' }]).accepted.length, 1)
  assert.equal(checkSelection([{ name: 'p.jpg', mimeType: 'image/jpeg', size: 25 * MB + 1, uri: 'x' }]).problems[0].code, 'TOO_LARGE')
  assert.equal(checkSelection([{ name: 'd.pdf', mimeType: 'application/pdf', size: 50 * MB, uri: 'x' }]).accepted.length, 1)
  assert.equal(checkSelection([{ name: 'd.pdf', mimeType: 'application/pdf', size: 50 * MB + 1, uri: 'x' }]).problems[0].code, 'TOO_LARGE')
})

test('executables are refused whatever the mime says; rest of the selection still goes', () => {
  const r = checkSelection([
    { name: 'setup.exe', mimeType: 'application/pdf', size: 10, uri: 'a' },
    { name: 'note.pdf', mimeType: 'application/pdf', size: 10, uri: 'b' },
  ])
  assert.equal(r.accepted.length, 1)
  assert.equal(r.problems[0].code, 'BLOCKED_TYPE')
  assert.equal(extensionOf('Report.FINAL.PDF'), 'pdf')
})

test('at most 10 attachments, counting what was already picked', () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ name: `f${i}.pdf`, mimeType: 'application/pdf', size: 5, uri: String(i) }))
  const r = checkSelection(items)
  assert.equal(r.accepted.length, 10)
  assert.equal(r.problems.filter(p => p.code === 'TOO_MANY').length, 2)
  assert.equal(checkSelection(items.slice(0, 3), { alreadyPicked: 9 }).accepted.length, 1)
})

test('caption over 1024 characters is reported', () => {
  assert.equal(checkSelection([], { caption: 'x'.repeat(1025) }).problems[0].code, 'CAPTION_TOO_LONG')
  assert.equal(checkSelection([], { caption: 'x'.repeat(1024) }).problems.length, 0)
})

test('kind detection from mime and (when mime is missing) extension; svg is a file', () => {
  assert.equal(kindOfFile('image/png', 'a.png'), 'IMAGE')
  assert.equal(kindOfFile('image/svg+xml', 'a.svg'), 'FILE')
  assert.equal(kindOfFile('video/quicktime', 'a.mov'), 'VIDEO')
  assert.equal(kindOfFile('audio/mpeg', 'a.mp3'), 'AUDIO_FILE')
  assert.equal(kindOfFile('', 'x.heic'), 'IMAGE')
  assert.equal(kindOfFile('audio/mp4', 'v.m4a', true), 'VOICE')
  assert.equal(kindOfFile('application/zip', 'a.zip'), 'FILE')
})

test('voice phases: normal → last-30-seconds countdown → hard limit at 15:00', () => {
  assert.equal(voicePhase(0).phase, 'recording')
  assert.equal(voicePhase(869_000).phase, 'recording')
  const c = voicePhase(870_001)
  assert.equal(c.phase, 'countdown')
  assert.equal(c.secondsLeft, 30)
  assert.equal(voicePhase(899_000).secondsLeft, 1)
  assert.equal(voicePhase(900_000).phase, 'limit')
  assert.equal(voicePhase(1_000_000).phase, 'limit')
})

test('a recording under one second is discarded', () => {
  assert.equal(isTooShort(999), true)
  assert.equal(isTooShort(1000), false)
})

test('slow mode countdown', () => {
  const now = 1_000_000
  assert.equal(slowModeLeft(now - 3000, 10, now), 7)
  assert.equal(slowModeLeft(now - 10_000, 10, now), 0)
  assert.equal(slowModeLeft(null, 30, now), 0)
  assert.equal(slowModeLeft(now - 1, 0, now), 0)
})

/* ---------------- file names ---------------- */

test('direction overrides are stripped so an extension cannot be disguised', () => {
  const disguised = 'invoice‮gnp.exe'
  assert.equal(stripBidi(disguised), 'invoicegnp.exe')
  assert.equal(displayFileName(disguised), 'invoicegnp.exe')
  assert.equal(stripBidi('a⁦b⁩c'), 'abc')
})

test('ZWNJ survives (Persian/Kurdish spelling needs it)', () => {
  assert.equal(stripBidi('می‌خواهم.pdf'), 'می‌خواهم.pdf')
})

test('long names are cut in the middle and keep their extension', () => {
  const out = displayFileName('a-very-long-document-name-for-the-quarterly-report-final-v2.pdf', 24)
  assert.ok(out.endsWith('.pdf'))
  assert.ok(out.includes('…'))
  assert.ok(Array.from(out).length <= 24)
  assert.equal(displayFileName('short.txt'), 'short.txt')
})

test('Arabic/Kurdish names are measured in code points, not UTF-16 units', () => {
  const name = 'ڕاپۆرتی-ساڵانەی-زانکۆ-بۆ-بەڕێوەبەرایەتی-گشتی.docx'
  const out = displayFileName(name, 20)
  assert.ok(out.endsWith('.docx'))
  assert.ok(Array.from(out).length <= 20)
})

test('size labels and glyphs', () => {
  assert.equal(fileSizeLabel(512), '512 B')
  assert.equal(fileSizeLabel(2048), '2 KB')
  assert.equal(fileSizeLabel(5 * MB), '5 MB')
  assert.equal(fileGlyph('a.PDF'), 'pdf')
  assert.equal(fileGlyph('x', 'audio/mpeg'), 'audio')
  assert.equal(fileGlyph('x'), 'file')
})

/* ---------------- live location ---------------- */

const fix = (lat, lng, at, acc = 10) => ({ latitude: lat, longitude: lng, accuracyMeters: acc, at })

test('first fix always sends; never faster than 10 s', () => {
  assert.deepEqual(shouldSendUpdate(null, fix(36, 44, 0)), { send: true, reason: 'FIRST' })
  assert.deepEqual(shouldSendUpdate(fix(36, 44, 0), fix(36.01, 44, 5_000)), { send: false, reason: 'TOO_SOON' })
})

test('moving ≥ 20 m sends after 10 s; 5–20 m waits for the 30 s tick; still waits for 3 min', () => {
  const base = fix(36, 44, 0)
  // ~0.0003° lat ≈ 33 m
  assert.equal(shouldSendUpdate(base, fix(36.0003, 44, 11_000)).reason, 'MOVED')
  // ~0.00009° ≈ 10 m
  assert.equal(shouldSendUpdate(base, fix(36.00009, 44, 20_000)).send, false)
  assert.equal(shouldSendUpdate(base, fix(36.00009, 44, 31_000)).reason, 'MOVING_TICK')
  // standing still
  assert.equal(shouldSendUpdate(base, fix(36.000001, 44, 60_000)).send, false)
  assert.equal(shouldSendUpdate(base, fix(36.000001, 44, 181_000)).reason, 'STILL_TICK')
})

test('haversine: ~111 km per degree of latitude', () => {
  const d = haversineMeters({ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 })
  assert.ok(Math.abs(d - 111_195) < 200)
})

test('accuracy labels; poor above 100 m; approximate overrides', () => {
  assert.equal(isPoorAccuracy(100), false)
  assert.equal(isPoorAccuracy(101), true)
  assert.match(accuracyLabel(12), /±12 m/)
  assert.match(accuracyLabel(250), /Poor accuracy/)
  assert.equal(accuracyLabel(12, true), 'Approximate location')
  assert.equal(roundApprox(36.123456), 36.123)
})

test('maps links need no SDK', () => {
  assert.match(mapsUrl(36.19, 44.01, 'Citadel', 'android'), /^geo:36.19,44.01\?q=/)
  assert.match(mapsUrl(36.19, 44.01, 'Citadel', 'ios'), /^https:\/\/maps\.apple\.com\//)
  assert.match(mapsUrl(36.19, 44.01, undefined, 'web'), /google\.com\/maps/)
})

test('viewer freshness: fresh < 2 min, stale 2–4, unavailable after', () => {
  const t = 1_000_000
  assert.equal(freshnessAt(t - 30_000, t), 'FRESH')
  assert.equal(freshnessAt(t - 120_000, t), 'STALE')
  assert.equal(freshnessAt(t - 240_000, t), 'UNAVAILABLE')
  assert.equal(agoLabel(t - 12_000, t), 'Updated 12 s ago')
  assert.equal(agoLabel(t - 180_000, t), 'Updated 3 min ago')
})

test('remaining time and end copy', () => {
  const t = 0
  assert.equal(remainingLabel(90 * 60_000, t), '1 h 30 min left')
  assert.equal(remainingLabel(30 * 60_000, t), '30 min left')
  assert.equal(remainingLabel(-5, 100), 'Ended')
  assert.equal(endedText('EXPIRED'), 'Live location ended')
  assert.match(endedText('PERMISSION_LOST'), /access was turned off/)
  assert.equal(endedText('ACTIVE'), '')
})

test('durations are exactly 15 min, 1 h, 8 h', () => {
  assert.deepEqual(LIVE_DURATIONS.map(d => d.seconds), [900, 3600, 28800])
})

test('share confirmation names the audience and the end time', () => {
  const s = shareConfirmation({ who: 'Sara', endsAtMs: Date.UTC(2026, 0, 1, 12, 0) })
  assert.match(s, /^Sara will see where you are until /)
  assert.match(shareConfirmation({ who: 'Group', people: 128, endsAtMs: 0 }), /128 people in this group/)
})

/* ---------------- auto-download / blur ---------------- */

test('defaults: photos & voice on both networks; video & documents Wi-Fi only', () => {
  const base = { senderKnown: true, prefs: null }
  assert.equal(decideMedia({ ...base, kind: 'IMAGE', network: 'mobile' }).download, true)
  assert.equal(decideMedia({ ...base, kind: 'VOICE', network: 'mobile' }).download, true)
  assert.equal(decideMedia({ ...base, kind: 'VIDEO', network: 'mobile' }).download, false)
  assert.equal(decideMedia({ ...base, kind: 'VIDEO', network: 'wifi' }).download, true)
  assert.equal(decideMedia({ ...base, kind: 'FILE', network: 'mobile' }).download, false)
  assert.equal(decideMedia({ ...base, kind: 'FILE', network: 'wifi' }).download, true)
  assert.equal(decideMedia({ ...base, kind: 'IMAGE', network: 'none' }).download, false)
})

test('unknown sender → blurred and NOT auto-downloaded; requests never download and show no previews', () => {
  const d = decideMedia({ kind: 'IMAGE', network: 'wifi', senderKnown: false })
  assert.deepEqual({ blur: d.blur, download: d.download }, { blur: true, download: false })
  const r = decideMedia({ kind: 'IMAGE', network: 'wifi', senderKnown: true, isRequest: true })
  assert.deepEqual({ blur: r.blur, download: r.download, noPreview: r.noPreview }, { blur: true, download: false, noPreview: true })
  assert.equal(decideMedia({ kind: 'IMAGE', network: 'wifi', senderKnown: false, blurUnknown: false }).download, true)
  assert.equal(decideMedia({ kind: 'IMAGE', network: 'none', senderKnown: false, isMine: true }).download, true)
})

test('autodownload merge keeps defaults for missing keys; type mapping', () => {
  const m = mergeAutoDownload({ video: { mobile: true } })
  assert.deepEqual(m.video, { wifi: true, mobile: true })
  assert.deepEqual(m.photos, { wifi: true, mobile: true })
  assert.equal(downloadTypeOf('AUDIO_FILE'), 'document')
  assert.equal(downloadTypeOf('VOICE'), 'voice')
})

/* ---------------- waveform / speed ---------------- */

test('base64 waveform (server) decodes to bars 0..1, peak = 1', () => {
  const bytes = Array.from({ length: 64 }, (_, i) => (i * 4) % 256)
  const b64 = Buffer.from(bytes).toString('base64')
  assert.deepEqual(base64Bytes(b64), bytes)
  const bars = decodeWaveform(b64, 32)
  assert.equal(bars.length, 32)
  assert.ok(bars.every(v => v >= 0 && v <= 1))
  assert.equal(Math.max(...bars), 1)
})

test('recorder base-36 and comma lists still decode; junk → null', () => {
  assert.equal(decodeWaveform('0123456789abcdefghijklmnopqrstuvwxyz', 8).length, 8)
  assert.equal(decodeWaveform('1,5,9,3,7,2', 4).length, 4)
  assert.equal(decodeWaveform('', 8), null)
  assert.equal(decodeWaveform('ab', 8), null)
  assert.equal(decodeWaveform('!!!!', 8), null)
})

test('speed cycles 1 → 1.5 → 2 → 1', () => {
  assert.equal(nextSpeed(1), 1.5)
  assert.equal(nextSpeed(1.5), 2)
  assert.equal(nextSpeed(2), 1)
  assert.equal(nextSpeed(0.75), 1, 'an unknown speed restarts the cycle')
})

test('auto-play next: first unplayed voice note from the same sender, in order', () => {
  const rows = [
    { id: '1', senderId: 'a', kind: 'VOICE' },
    { id: '2', senderId: 'a', kind: 'VOICE' },
    { id: '3', senderId: 'a', kind: 'IMAGE' },
    { id: '4', senderId: 'a', kind: 'VOICE' },
    { id: '5', senderId: 'b', kind: 'VOICE' },
  ]
  assert.equal(nextUnplayed(rows, '1', new Set()).id, '2')
  assert.equal(nextUnplayed(rows, '1', new Set(['2'])).id, '4')
  assert.equal(nextUnplayed(rows, '4', new Set()), null, 'a different sender ends the run')
  assert.equal(nextUnplayed(rows, 'zz', new Set()), null)
})

/* ---------------- group text ---------------- */

test('system messages: params parse, plural variants, bidi-isolated names', () => {
  const sp = parseSystemParams('{"k":"chat.group.member_added","p":{"actor":"@aram","target":"@sara","n":1}}')
  assert.equal(sp.k, 'chat.group.member_added')
  const strings = {
    'chat.group.member_added': '{actor} added {target}',
    'chat.group.member_added.other': '{actor} added {n} members',
  }
  const one = renderSystem(sp, strings, 'en')
  assert.equal(one, '⁨@aram⁩ added ⁨@sara⁩')
  const many = renderSystem({ k: 'chat.group.member_added', p: { actor: '@aram', n: 3 } }, strings, 'en')
  assert.equal(many, '⁨@aram⁩ added 3 members')
  assert.equal(renderSystem(sp, {}, 'en'), null)
  assert.equal(parseSystemParams('not json'), null)
  assert.equal(parseSystemParams(null), null)
})

test('plural categories differ per language', () => {
  assert.equal(pluralCategory(1, 'en'), 'one')
  assert.equal(pluralCategory(5, 'en'), 'other')
  assert.equal(pluralCategory(2, 'ar'), 'two')
  assert.equal(pluralCategory(3, 'ar'), 'few')
  assert.equal(pluralCategory(11, 'ar'), 'many')
})

test('actor ids are resolved to names when a resolver is given', () => {
  const out = renderSystem({ k: 'k', p: { actor: 'u1' } }, { k: '{actor} left' }, 'en', id => (id === 'u1' ? 'Aram' : null))
  assert.equal(out, '⁨Aram⁩ left')
})

test('mention picker opens only on a real @token', () => {
  assert.deepEqual(mentionAt('hi @sa', 6), { query: 'sa', start: 3 })
  assert.deepEqual(mentionAt('@', 1), { query: '', start: 0 })
  assert.equal(mentionAt('mail me at a@b.com', 18), null)
  assert.equal(mentionAt('hi @sara and', 12), null)
  assert.equal(applyMention('hi @sa', { start: 3 }, 6, 'sara'), 'hi @sara ')
})

test('@everyone detection', () => {
  assert.equal(mentionsEveryone('hello @everyone!'), false, 'punctuation glued on is not a clean token')
  assert.equal(mentionsEveryone('hello @everyone'), true)
  assert.equal(mentionsEveryone('@all please'), true)
  assert.equal(mentionsEveryone('@allison'), false)
})

test('send denial codes map to copy; unknown codes map to null', () => {
  assert.match(sendDenial('ANNOUNCEMENT_MODE'), /Only admins/)
  assert.match(sendDenial('PIN_LIMIT'), /3 messages/)
  assert.equal(sendDenial('SOMETHING_NEW'), null)
  assert.equal(sendDenial(undefined), null)
})

test('mute summary', () => {
  assert.equal(muteSummary('8h', false), 'Muted for 8 hours')
  assert.equal(muteSummary('always', true), 'Muted · mentions only')
  assert.equal(muteSummary('off', true), 'Mentions only')
  assert.equal(muteSummary(null, false), 'Not muted')
})

test('link preview: first http(s) URL, sentence punctuation trimmed', () => {
  assert.equal(firstHttpUrl('look https://example.org/a?b=1.'), 'https://example.org/a?b=1')
  assert.equal(firstHttpUrl('(see https://example.org/x)'), 'https://example.org/x')
  assert.equal(firstHttpUrl('https://en.wikipedia.org/wiki/Foo_(film) is it'), 'https://en.wikipedia.org/wiki/Foo_(film)')
  assert.equal(firstHttpUrl('no link here'), null)
  assert.equal(firstHttpUrl('ftp://example.org/x'), null)
  assert.equal(firstHttpUrl('a https://a.test/1 b https://b.test/2'), 'https://a.test/1')
  assert.equal(hostOf('https://www.example.org/p'), 'example.org')
})
