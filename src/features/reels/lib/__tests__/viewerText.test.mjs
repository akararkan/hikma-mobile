// Reels viewer text rules (Nibras_Reels_Viewer_Prompt §3–§5). Run: node --test src/features/reels/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  publishLabel, fullPublishDate, captionDateTime, relativeA11y, reelCount, exactCount, sanitizeName, stripFakeBadge,
  displayNameOf, handleRun, nameRun, cleanHandle, graphemes, graphemesFallback, truncateGraphemes,
  followPill, identityA11y, calendarFields, viewerLang, canEditComment,
} from '../viewerText.ts'
import { noteServerDate, serverNow, resetServerClock } from '../../../../shared/lib/serverClock.ts'

const NOW = Date.parse('2026-12-20T12:00:00Z')
const ago = ms => NOW - ms
const MIN = 60_000, HOUR = 3_600_000, DAY = 86_400_000

test('§4.2 every row of the short-label table (UTC viewer)', () => {
  const z = { timeZone: 'UTC' }
  assert.equal(publishLabel(ago(0), NOW, 'en', z), 'Just now')
  assert.equal(publishLabel(ago(59_000), NOW, 'en', z), 'Just now')
  assert.equal(publishLabel(ago(MIN), NOW, 'en', z), '1m')
  assert.equal(publishLabel(ago(12 * MIN + 30_000), NOW, 'en', z), '12m')
  assert.equal(publishLabel(ago(59 * MIN), NOW, 'en', z), '59m')
  assert.equal(publishLabel(ago(HOUR), NOW, 'en', z), '1h')
  assert.equal(publishLabel(ago(5 * HOUR), NOW, 'en', z), '5h')
  assert.equal(publishLabel(ago(23 * HOUR + 59 * MIN), NOW, 'en', z), '23h')
  assert.equal(publishLabel(ago(DAY), NOW, 'en', z), '1d')
  assert.equal(publishLabel(ago(3 * DAY), NOW, 'en', z), '3d')
  assert.equal(publishLabel(ago(6 * DAY + 23 * HOUR), NOW, 'en', z), '6d')
  assert.equal(publishLabel(ago(7 * DAY), NOW, 'en', z), '1w')
  assert.equal(publishLabel(ago(14 * DAY), NOW, 'en', z), '2w')
  assert.equal(publishLabel(ago(27 * DAY + 23 * HOUR), NOW, 'en', z), '3w')
  /* 28 days → day + month (still this year) */
  assert.equal(publishLabel('2026-11-22T08:00:00Z', NOW, 'en', z), 'Nov 22')
  assert.equal(publishLabel('2026-01-02T08:00:00Z', NOW, 'en', z), 'Jan 2')
  /* earlier years → with the year */
  assert.equal(publishLabel('2025-12-12T21:41:00Z', NOW, 'en', z), 'Dec 12, 2025')
  assert.equal(publishLabel('2019-03-01T00:00:00Z', NOW, 'en', z), 'Mar 1, 2019')
})

test('a future timestamp (wrong phone clock) reads "Just now", never "in 3h"', () => {
  assert.equal(publishLabel(NOW + 3 * HOUR, NOW, 'en'), 'Just now')
  assert.equal(publishLabel(NOW + 10 * DAY, NOW, 'ar'), 'الآن')
})

test('bad input never prints a raw key or NaN', () => {
  assert.equal(publishLabel(null, NOW), '')
  assert.equal(publishLabel('not a date', NOW), '')
  assert.equal(fullPublishDate(undefined), '')
  assert.equal(relativeA11y('', NOW), '')
})

test('time zones: the calendar day follows the VIEWER (UTC+3 vs UTC-8)', () => {
  /* 2026-01-31T22:30Z is Feb 1 in Baghdad and Jan 31 in Los Angeles */
  const at = '2026-01-31T22:30:00Z'
  assert.equal(publishLabel(at, NOW, 'en', { timeZone: 'Asia/Baghdad' }), 'Feb 1')
  assert.equal(publishLabel(at, NOW, 'en', { timeZone: 'America/Los_Angeles' }), 'Jan 31')
  /* New Year boundary: Dec 31 2025 23:30 UTC is already 2026 in Baghdad → no year */
  const nye = '2025-12-31T23:30:00Z'
  assert.equal(publishLabel(nye, NOW, 'en', { timeZone: 'UTC' }), 'Dec 31, 2025')
  assert.equal(publishLabel(nye, NOW, 'en', { timeZone: 'Asia/Baghdad' }), 'Jan 1')
})

test('DST: the wall-clock hour comes from Intl, not hand arithmetic', () => {
  /* Berlin: CET (UTC+1) in winter, CEST (UTC+2) after 2026-03-29 01:00Z */
  const before = calendarFields(Date.parse('2026-03-29T00:30:00Z'), 'Europe/Berlin')
  const after = calendarFields(Date.parse('2026-03-29T01:30:00Z'), 'Europe/Berlin')
  assert.equal(before.hour, 1)
  assert.equal(after.hour, 3)
  const ny = fullPublishDate('2026-11-01T06:30:00Z', 'en', { timeZone: 'America/New_York', hour12: true })
  assert.match(ny, /Sunday, November 1, 2026 at 1:30\s?AM/)
})

test('§4.2 the four languages (drafts) and Arabic-Indic digits', () => {
  const z = { timeZone: 'UTC' }
  assert.equal(publishLabel(ago(5 * HOUR), NOW, 'ar', z), '5 س')
  assert.equal(publishLabel(ago(5 * HOUR), NOW, 'ar', { ...z, arabicDigits: true }), '٥ س')
  assert.equal(publishLabel(ago(3 * DAY), NOW, 'ckb', z), '3 ڕ')
  assert.equal(publishLabel(ago(2 * 7 * DAY), NOW, 'kmr', z), '2h')
  assert.equal(publishLabel('2025-12-12T10:00:00Z', NOW, 'ar', z), '12 ديسمبر 2025')
  assert.equal(publishLabel('2026-06-05T10:00:00Z', NOW, 'ckb', z), '5ی حوزەیران')
  assert.equal(publishLabel('2026-06-05T10:00:00Z', NOW, 'kmr', z), '5 Hez')
  for (const l of ['en', 'ar', 'ckb', 'kmr']) {
    for (const ms of [0, 5 * MIN, 5 * HOUR, 5 * DAY, 15 * DAY, 60 * DAY, 800 * DAY]) {
      const s = publishLabel(ago(ms), NOW, l, z)
      assert.ok(s && !/[{}]|undefined|NaN/.test(s), `${l} ${ms}: ${s}`)
    }
  }
})

test('§4.3 full date: English long form, table form for Sorani/Kurmanji', () => {
  const at = '2026-12-12T21:41:00Z'
  assert.match(fullPublishDate(at, 'en', { timeZone: 'UTC', hour12: true }), /^Saturday, December 12, 2026 at 9:41\s?PM$/)
  assert.match(fullPublishDate(at, 'en', { timeZone: 'UTC', hour12: false }), /21:41/)
  assert.equal(fullPublishDate(at, 'ckb', { timeZone: 'UTC' }), 'شەممە، 12 کانوونی یەکەم 2026 کاتژمێر 21:41')
  assert.equal(fullPublishDate(at, 'kmr', { timeZone: 'UTC' }), 'Şemî, 12 Berfanbar 2026 saet 21:41')
  const ar = fullPublishDate(at, 'ar', { timeZone: 'UTC' })
  assert.match(ar, /[؀-ۿ]/)
  assert.doesNotMatch(ar, /[{}]|undefined/)
})

test('a11y relative text is plural-correct (Arabic six forms)', () => {
  assert.equal(relativeA11y(ago(3 * DAY), NOW, 'en'), '3 days ago')
  assert.equal(relativeA11y(ago(DAY), NOW, 'en'), '1 day ago')
  assert.equal(relativeA11y(ago(2 * DAY), NOW, 'ar'), 'منذ يومين')
  assert.equal(relativeA11y(ago(5 * DAY), NOW, 'ar'), 'منذ 5 أيام')
  assert.equal(relativeA11y(ago(11 * MIN), NOW, 'ar'), 'منذ 11 دقيقة')
  assert.equal(identityA11y('sara.k', true, ago(3 * DAY), NOW, 'en'), 'Reel by sara.k, verified account, published 3 days ago')
  assert.equal(identityA11y('@omar', false, ago(30_000), NOW, 'en'), 'Reel by omar, published just now')
})

test('§5.2 counts truncate, never round up', () => {
  assert.equal(reelCount(0), '')
  assert.equal(reelCount(-4), '')
  assert.equal(reelCount(null), '')
  assert.equal(reelCount(1), '1')
  assert.equal(reelCount(999), '999')
  assert.equal(reelCount(1000), '1K')
  assert.equal(reelCount(1250), '1.2K')
  assert.equal(reelCount(1999), '1.9K')
  assert.equal(reelCount(9999), '9.9K')
  assert.equal(reelCount(10_000), '10K')
  assert.equal(reelCount(12_400), '12K')
  assert.equal(reelCount(999_999), '999K')
  assert.equal(reelCount(1_000_000), '1M')
  assert.equal(reelCount(1_299_999), '1.2M')
  assert.equal(reelCount(12_345_678), '12.3M')
  assert.equal(reelCount(2_500_000_000), '2.5B')
  assert.equal(reelCount(1250, 'ar'), '1٫2 ألف')
  assert.equal(reelCount(1250, 'ar', { arabicDigits: true }), '١٫٢ ألف')
  assert.equal(reelCount(12_400, 'ckb'), '12 هەزار')
  assert.equal(reelCount(1_200_000, 'kmr'), '1.2 milyon')
  assert.equal(exactCount(12_400), '12,400')
})

test('§3.2 sanitizer: bidi overrides, isolates, controls, zero-width — ZWNJ survives', () => {
  assert.equal(sanitizeName('Sara‮gnp.exe'), 'Saragnp.exe')
  assert.equal(sanitizeName('⁦Omar⁩'), 'Omar')
  assert.equal(sanitizeName('A​l⁠i﻿'), 'Ali')
  assert.equal(sanitizeName('مه‌دی'), 'مه‌دی', 'ZWNJ is Persian/Kurdish spelling')
  assert.equal(sanitizeName('Line\nbreak\tand   spaces'), 'Line break and spaces')
  assert.equal(sanitizeName('​‎‮  ⁩'), '', 'invisible-only names are rejected')
  assert.equal(sanitizeName('‌‌'), '', 'a lone ZWNJ is not a name')
  /* ZWJ only survives inside an emoji sequence */
  const family = '👨‍👩‍👧'
  assert.equal(sanitizeName(`Dad ${family}`), `Dad ${family}`)
  assert.equal(sanitizeName('a‍b'), 'ab')
})

test('§3.2 a check-mark in the name never looks like a badge', () => {
  assert.equal(stripFakeBadge('Sara ✔'), 'Sara')
  assert.equal(stripFakeBadge('Sara ✅'), 'Sara')
  assert.equal(stripFakeBadge('Sara☑️'), 'Sara')
  assert.equal(stripFakeBadge('Sara 🔵'), 'Sara')
  assert.equal(stripFakeBadge('Sara ✔ ✔'), 'Sara')
  assert.equal(stripFakeBadge('✔ Sara'), '✔ Sara', 'only a TAIL looks like a badge')
  assert.equal(displayNameOf('Omar ‮✔'), 'Omar')
})

test('§3.2 handle and name isolation', () => {
  assert.equal(handleRun('sara.k'), '⁦@sara.k⁩')
  assert.equal(handleRun('@@sara.k'), '⁦@sara.k⁩', 'never a double @')
  assert.equal(cleanHandle('sa‮ra<b>'), 'sarab')
  assert.equal(handleRun(''), '')
  assert.equal(nameRun('سارا'), '⁨سارا⁩')
  assert.equal(nameRun('‮'), '')
})

test('§3.2 graphemes: never cut a Kurdish letter, an emoji or a flag in half', () => {
  const cases = ['ڕۆژ', 'ئێمە', 'é', 'é', '👍🏽', '👨‍👩‍👧', '🇮🇶🇹🇷', 'مه‌دی']
  assert.deepEqual(graphemesFallback('éx'), ['é', 'x'])
  assert.deepEqual(graphemesFallback('👍🏽!'), ['👍🏽', '!'])
  assert.deepEqual(graphemesFallback('👨‍👩‍👧a'), ['👨‍👩‍👧', 'a'])
  assert.deepEqual(graphemesFallback('🇮🇶🇹🇷'), ['🇮🇶', '🇹🇷'])
  for (const c of cases) assert.equal(graphemes(c).join(''), c)
  assert.equal(graphemes('🇮🇶🇹🇷').length, 2)
  assert.equal(truncateGraphemes('👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧', 2), '👨‍👩‍👧…')
  assert.equal(truncateGraphemes('short', 10), 'short')
  assert.equal(truncateGraphemes('ééé', 2), 'é…')
})

test('§5.4 follow pill states', () => {
  const base = { isMine: false, signedIn: true, following: false }
  assert.equal(followPill({ ...base, isMine: true }), 'none')
  assert.equal(followPill(base), 'follow')
  assert.equal(followPill({ ...base, following: true }), 'none')
  assert.equal(followPill({ ...base, following: null }), 'none', 'unknown → nothing flickers in')
  assert.equal(followPill({ ...base, requested: true }), 'requested')
  assert.equal(followPill({ ...base, followState: 'FOLLOWED_BY' }), 'follow_back')
  assert.equal(followPill({ ...base, followState: 'FOLLOWS_YOU' }), 'follow_back', 'the server vocabulary')
  assert.equal(followPill({ ...base, followState: 'SELF' }), 'none')
  assert.equal(followPill({ ...base, followState: 'MUTUAL' }), 'none')
  assert.equal(followPill({ ...base, followState: 'REQUESTED' }), 'requested')
  assert.equal(followPill({ ...base, signedIn: false, following: null }), 'follow')
})

test('server clock: the offset comes from the Date header, sanity-bounded', () => {
  resetServerClock()
  const device = Date.parse('2026-12-20T12:00:00Z')
  noteServerDate('Sun, 20 Dec 2026 11:00:00 GMT', device)   // phone is 1h fast
  assert.equal(serverNow(device), device - HOUR)
  /* a second sample inside 10 minutes is ignored (no jitter) */
  noteServerDate('Sun, 20 Dec 2026 13:00:00 GMT', device + 1000)
  assert.equal(serverNow(device), device - HOUR)
  /* a wild header (cached / proxy) is ignored */
  resetServerClock()
  noteServerDate('Mon, 01 Jan 2001 00:00:00 GMT', device)
  assert.equal(serverNow(device), device)
  noteServerDate('garbage', device)
  assert.equal(serverNow(device), device)
  /* with the phone 1h fast, a reel published 30 min ago is "30m", not "1h" */
  noteServerDate('Sun, 20 Dec 2026 11:00:00 GMT', device)
  assert.equal(publishLabel(Date.parse('2026-12-20T10:30:00Z'), serverNow(device), 'en'), '30m')
  resetServerClock()
})

test('viewerLang maps the theme wire value', () => {
  assert.equal(viewerLang('AR'), 'ar'); assert.equal(viewerLang('KU'), 'ckb'); assert.equal(viewerLang('EN'), 'en')
  assert.equal(viewerLang('kmr'), 'kmr'); assert.equal(viewerLang(undefined), 'en')
})

test('captionDateTime: the date without the weekday, then the time', () => {
  assert.equal(captionDateTime(undefined), '')
  const s = captionDateTime('2026-12-17T15:19:00Z', 'en', { timeZone: 'Europe/Sarajevo', hour12: true })
  assert.match(s, /^December 17, 2026 · 4:19\s?PM$/)
  const ku = captionDateTime('2026-12-17T15:19:00Z', 'ckb', { timeZone: 'UTC' })
  assert.ok(ku.includes('2026') && ku.includes(' · '))
})

test('canEditComment: open for 15 minutes, closed after, unknown time left to the server', () => {
  assert.equal(canEditComment(new Date(ago(14 * 60_000)).toISOString(), NOW), true)
  assert.equal(canEditComment(new Date(ago(16 * 60_000)).toISOString(), NOW), false)
  assert.equal(canEditComment(null, NOW), true)
  assert.equal(canEditComment('not a date', NOW), true)
})
