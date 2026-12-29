// Notifications brief §3–§6, §9: catalogue, routes, text, permission policy, sections, seen tracker. Run: npm run test:notifications
import test from 'node:test'
import assert from 'node:assert/strict'
import { CATALOGUE, GROUPS, priorityOf, shouldShowForegroundBanner, filterOf, isGroupLocked, isKnownType } from '../catalogue.ts'
import { routeFor, parkTarget, takeParked } from '../routes.ts'
import { actorsLabel, notificationLine, relativeTime, rowAccessibilityLabel, isolate, tp } from '../text.ts'
import { decidePrompt, afterDecline, afterAllow, afterBannerDismiss, parsePromptState, EMPTY_PROMPT_STATE, COOLDOWN_MS } from '../permissionPrompt.ts'
import { buildSections, sectionOf, matchesFilter } from '../inboxSections.ts'
import { SeenTracker, badgeLabel } from '../seenTracker.ts'
import { pluralCategory, REQUIRED_FORMS } from '../../../../shared/i18n/plural.ts'
import { notifEn, notifAr, notifCkb } from '../../../../shared/i18n/locales/ns/notif.ts'

/* ---------------- catalogue ---------------- */

test('catalogue: 20 types, defaults per §3.2', () => {
  assert.equal(Object.keys(CATALOGUE).length, 20)
  assert.equal(CATALOGUE['social.like'].defaultPush, 'off')
  assert.equal(CATALOGUE['content.published'].defaultPush, 'quiet')
  assert.equal(CATALOGUE['friend.activity'].defaultPush, 'off')
  assert.equal(CATALOGUE['security.login'].priority, 'P0')
  assert.equal(CATALOGUE['chat.message'].priority, 'P0')
  assert.equal(CATALOGUE['content.review'].priority, 'P0')
})

test('catalogue: every type belongs to exactly one settings group and every group type exists', () => {
  const seen = new Map()
  for (const g of GROUPS) for (const t of g.types) {
    assert.ok(isKnownType(t), t)
    assert.ok(!seen.has(t), `${t} in two groups`)
    seen.set(t, g.group)
    assert.equal(CATALOGUE[t].group, g.group, t)
  }
  assert.equal(seen.size, 20)
})

test('settings groups: Security is locked on; Likes and Suggestions default push off', () => {
  assert.equal(isGroupLocked('security'), true)
  assert.equal(isGroupLocked('messages'), false)
  assert.equal(GROUPS.find(g => g.group === 'likes').push, false)
  assert.equal(GROUPS.find(g => g.group === 'suggestions').push, false)
  assert.equal(GROUPS.find(g => g.group === 'suggestions').inbox, false)
  assert.equal(GROUPS.length, 10)
})

test('foreground banner: P0/P1 only, never on the relevant screen', () => {
  assert.equal(shouldShowForegroundBanner('chat.message', false), true)
  assert.equal(shouldShowForegroundBanner('social.follow', false), true)
  assert.equal(shouldShowForegroundBanner('social.like', false), false)       // P2
  assert.equal(shouldShowForegroundBanner('system.announcement', false), false) // P3
  assert.equal(shouldShowForegroundBanner('chat.message', true), false)
  assert.equal(priorityOf('nonsense.type'), 'P2')
})

test('inbox filters map types; unknown types only appear under All', () => {
  assert.equal(filterOf('social.comment'), 'interactions')
  assert.equal(filterOf('social.follow'), 'followers')
  assert.equal(filterOf('share.received'), 'shares')
  assert.equal(filterOf('content.review'), 'uploads')
  assert.equal(filterOf('chat.message'), null)
  assert.equal(matchesFilter({ id: 'x', type: 'weird', updatedAt: 0, unread: true }, 'all'), true)
  assert.equal(matchesFilter({ id: 'x', type: 'weird', updatedAt: 0, unread: true }, 'interactions'), false)
})

/* ---------------- routes (§9.1) ---------------- */

const ROUTES = [
  ['chat message at the message', { type: 'chat.message', conversationId: 'c1', messageId: 'm9' }, { pathname: '/chat/c1', params: { m: 'm9' } }],
  ['group message', { type: 'chat.group_message', conversationId: 'g1', messageId: 'm2' }, { pathname: '/chat/g1', params: { m: 'm2' } }],
  ['chat mention', { type: 'chat.mention', conversationId: 'g1', messageId: 'm3' }, { pathname: '/chat/g1', params: { m: 'm3' } }],
  ['chat without a message id', { type: 'chat.message', conversationId: 'c1' }, { pathname: '/chat/c1' }],
  ['chat without a conversation → nothing to open', { type: 'chat.message' }, null],
  ['message request', { type: 'chat.request' }, { pathname: '/chat/requests' }],
  ['comment on a post', { type: 'social.comment', targetType: 'post', targetId: 'p1', commentId: 'k4' }, { pathname: '/post/p1', params: { comment: 'k4' } }],
  ['comment on a reel', { type: 'social.comment', targetType: 'reel', targetId: 'r1', commentId: 'k4' }, { pathname: '/reels/r1', params: { comment: 'k4' } }],
  ['reply', { type: 'social.reply', targetType: 'post', targetId: 'p1', commentId: 'k5' }, { pathname: '/post/p1', params: { comment: 'k5' } }],
  ['mention in a post', { type: 'social.mention', targetType: 'post', targetId: 'p2' }, { pathname: '/post/p2' }],
  ['like on a post', { type: 'social.like', targetType: 'post', targetId: 'p3' }, { pathname: '/post/p3' }],
  ['like on a reel', { type: 'social.like', targetType: 'reel', targetId: 'r3' }, { pathname: '/reels/r3' }],
  ['tag', { type: 'social.tag', targetType: 'post', targetId: 'p4' }, { pathname: '/post/p4' }],
  ['single follower → profile by handle', { type: 'social.follow', username: 'dilan', actorCount: 1 }, { pathname: '/u/dilan' }],
  ['single follower by id', { type: 'social.follow', userId: 'u7' }, { pathname: '/user/u7' }],
  ['aggregated followers → my followers list', { type: 'social.follow', actorCount: 9, recipientId: 'me1' }, { pathname: '/user/me1/followers' }],
  ['follow request', { type: 'social.follow_request' }, { pathname: '/settings/privacy/follow-requests' }],
  ['follow accepted', { type: 'social.follow_accepted', username: 'aryan' }, { pathname: '/u/aryan' }],
  ['story reaction', { type: 'story.reaction', storyAuthorId: 'me1', storyId: 's9' }, { pathname: '/story/me1', params: { id: 's9' } }],
  ['story mention', { type: 'story.mention', userId: 'u2', storyId: 's1' }, { pathname: '/story/u2', params: { id: 's1' } }],
  ['share received → the chat with the card', { type: 'share.received', conversationId: 'c4', messageId: 'm44' }, { pathname: '/chat/c4', params: { m: 'm44' } }],
  ['content published', { type: 'content.published', targetType: 'reel', targetId: 'r8' }, { pathname: '/reels/r8' }],
  ['content under review → job details', { type: 'content.review', jobId: 'j1' }, { pathname: '/create/uploads', params: { job: 'j1' } }],
  ['content review without a job', { type: 'content.review' }, { pathname: '/create/uploads' }],
  ['security sign-in', { type: 'security.login' }, { pathname: '/settings/security' }],
  ['unknown type → no route', { type: 'mystery' }, null],
]
for (const [name, target, expected] of ROUTES) test(`route: ${name}`, () => assert.deepEqual(routeFor(target), expected))

test('signed-out tap is parked, survives sign-in, and expires after an hour', () => {
  const href = { pathname: '/post/p1' }
  const p = parkTarget(href, 1000)
  assert.deepEqual(takeParked(p, 1000 + 60_000), href)
  assert.equal(takeParked(p, 1000 + 2 * 60 * 60 * 1000), null)
  assert.equal(takeParked(null, 5), null)
})

/* ---------------- plurals ---------------- */

test('plural categories: English and Kurdish are one/other; Arabic has six forms', () => {
  assert.equal(pluralCategory('en', 1), 'one'); assert.equal(pluralCategory('en', 0), 'other'); assert.equal(pluralCategory('en', 5), 'other')
  assert.equal(pluralCategory('ckb', 1), 'one'); assert.equal(pluralCategory('ckb', 2), 'other')
  const ar = (n) => pluralCategory('ar', n)
  assert.deepEqual([0, 1, 2, 3, 10, 11, 99, 100, 101, 102, 103, 111, 200].map(ar),
    ['zero', 'one', 'two', 'few', 'few', 'many', 'many', 'other', 'other', 'other', 'few', 'many', 'other'])
  assert.deepEqual(REQUIRED_FORMS.ar, ['zero', 'one', 'two', 'few', 'many', 'other'])
})

/* ---------------- text ---------------- */

// A tiny i18next stand-in: nested lookup + {{x}} interpolation + defaultValue.
const makeT = (res) => (key, opts = {}) => {
  const v = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), res)
  if (typeof v !== 'string') return opts.defaultValue !== undefined ? opts.defaultValue : key
  return v.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => String(opts[k] ?? ''))
}
const tEn = makeT({ notif: notifEn }), tAr = makeT({ notif: notifAr }), tCkb = makeT({ notif: notifCkb })
const strip = (s) => s.replace(/[⁨⁩]/g, '')

test('actors label: 1 → name; 2 → "A and B"; 3+ → "A, B and N others" (N-2, singular for one)', () => {
  assert.equal(strip(actorsLabel(tEn, 'en', ['Aryan'], 1)), 'Aryan')
  assert.equal(strip(actorsLabel(tEn, 'en', ['Aryan', 'Dilan'], 2)), 'Aryan and Dilan')
  assert.equal(strip(actorsLabel(tEn, 'en', ['Aryan', 'Dilan', 'Hawre'], 3)), 'Aryan, Dilan and 1 other')
  assert.equal(strip(actorsLabel(tEn, 'en', ['Aryan', 'Dilan', 'Hawre'], 7)), 'Aryan, Dilan and 5 others')
})

test('notification line: English sentences', () => {
  assert.equal(strip(notificationLine(tEn, 'en', 'social.like', ['Aryan'], 1)), 'Aryan liked your post')
  assert.equal(strip(notificationLine(tEn, 'en', 'social.like', ['Aryan', 'Dilan'], 2)), 'Aryan and Dilan liked your post')
  assert.equal(strip(notificationLine(tEn, 'en', 'social.follow', ['Aryan', 'Dilan', 'X'], 9)), 'Aryan, Dilan and 7 others started following you')
  assert.equal(notificationLine(tEn, 'en', 'content.published', [], 1), 'Your post is live')
  assert.equal(notificationLine(tEn, 'en', 'unheard.of', ['A'], 1), 'New notification')
})

test('notification line: Arabic agrees with the number of actors (single / dual / plural verb)', () => {
  assert.equal(strip(notificationLine(tAr, 'ar', 'social.like', ['آرين'], 1)), 'آرين أعجب بمنشورك')
  assert.equal(strip(notificationLine(tAr, 'ar', 'social.like', ['آرين', 'ديلان'], 2)), 'آرين وديلان أعجبا بمنشورك')
  assert.match(strip(notificationLine(tAr, 'ar', 'social.like', ['آرين', 'ديلان', 'هاوري'], 5)), /أعجبوا بمنشورك$/)
})

test('notification line: Arabic "others" uses the right plural form for N-2 (1, 2, 3–10, 11–99, 100)', () => {
  const others = (total) => strip(actorsLabel(tAr, 'ar', ['أ', 'ب'], total))
  assert.match(others(3), /وشخص آخر$/)
  assert.match(others(4), /وشخصين آخرين$/)
  assert.match(others(6), /و4 أشخاص آخرين$/)
  assert.match(others(20), /و18 شخصًا آخر$/)
  assert.match(others(102), /و100 شخص آخر$/)
})

test('notification line: Sorani', () => {
  assert.equal(strip(notificationLine(tCkb, 'ckb', 'social.like', ['ئاری'], 1)), 'ئاری حەزی لە پۆستەکەت کرد')
  assert.match(strip(actorsLabel(tCkb, 'ckb', ['ئا', 'ب'], 9)), /7 کەسی تر$/)
})

test('names are bidi-isolated so a Latin name cannot scramble an Arabic sentence', () => {
  assert.equal(isolate('Aryan'), '⁨Aryan⁩')
  assert.ok(notificationLine(tAr, 'ar', 'social.like', ['Aryan'], 1).includes('⁨Aryan⁩'))
})

test('tp falls back from the specific form to other, then to a plain string', () => {
  const t = makeT({ a: { other: 'O {{count}}', one: 'ONE' }, b: 'plain {{count}}' })
  assert.equal(tp(t, 'a', 1, 'en'), 'ONE')
  assert.equal(tp(t, 'a', 4, 'en'), 'O 4')
  assert.equal(tp(t, 'b', 4, 'en'), 'plain 4')
})

test('relative time: now · minutes · hours · days · then a date', () => {
  const now = Date.UTC(2026, 11, 22, 12)
  const full = (d) => `D${d.getUTCDate()}`
  assert.equal(relativeTime(tEn, now - 20_000, now, full), 'now')
  assert.equal(relativeTime(tEn, now - 5 * 60_000, now, full), '5m')
  assert.equal(relativeTime(tEn, now - 3 * 3_600_000, now, full), '3h')
  assert.equal(relativeTime(tEn, now - 2 * 86_400_000, now, full), '2d')
  assert.equal(relativeTime(tEn, now - 9 * 86_400_000, now, full), 'D13')
  assert.equal(relativeTime(tEn, now + 5000, now, full), 'now')            // clock skew never goes negative
})

test('row accessibility label is ONE composed string: line, time, state', () => {
  assert.equal(rowAccessibilityLabel(tEn, 'Aryan and 2 others liked your post', '5m', true), 'Aryan and 2 others liked your post, 5m, unread')
  assert.equal(rowAccessibilityLabel(tEn, 'x', '1h', false), 'x, 1h, read')
})

/* ---------------- permission policy (§4) ---------------- */

const DAY = 24 * 60 * 60 * 1000
const T = 1_800_000_000_000

test('permission: never at first launch (no moment) and never once granted', () => {
  assert.deepEqual(decidePrompt('undetermined', null, EMPTY_PROMPT_STATE, T), { action: 'none' })
  assert.deepEqual(decidePrompt('granted', 'first_message', EMPTY_PROMPT_STATE, T), { action: 'none' })
})

test('permission: a first message / follow / post shows the pre-permission sheet', () => {
  for (const moment of ['first_message', 'first_follow', 'first_post']) {
    assert.deepEqual(decidePrompt('undetermined', moment, EMPTY_PROMPT_STATE, T), { action: 'show_pre_permission', moment })
  }
})

test('permission: "Not now" waits 14 days, then asks again at a NEW moment, at most 3 times, then stops', () => {
  let s = afterDecline(EMPTY_PROMPT_STATE, 'first_message', T)
  assert.deepEqual(decidePrompt('undetermined', 'first_follow', s, T + 5 * DAY), { action: 'none' })      // cooling down
  assert.deepEqual(decidePrompt('undetermined', 'first_message', s, T + 15 * DAY), { action: 'none' })    // same moment: once
  assert.deepEqual(decidePrompt('undetermined', 'first_follow', s, T + 15 * DAY), { action: 'show_pre_permission', moment: 'first_follow' })
  s = afterDecline(s, 'first_follow', T + 15 * DAY)
  s = afterDecline(s, 'first_post', T + 30 * DAY)
  assert.equal(s.declines, 3)
  assert.deepEqual(decidePrompt('undetermined', 'first_post', { ...s, usedMoments: [] }, T + 90 * DAY), { action: 'none' })
})

test('permission: allowing marks the moment used and does not count as a decline', () => {
  const s = afterAllow(EMPTY_PROMPT_STATE, 'first_message')
  assert.equal(s.declines, 0)
  assert.deepEqual(s.usedMoments, ['first_message'])
})

test('permission: denied at OS level → one calm settings banner, not repeated for 14 days', () => {
  assert.deepEqual(decidePrompt('denied', null, EMPTY_PROMPT_STATE, T), { action: 'show_settings_banner' })
  const dismissed = afterBannerDismiss(EMPTY_PROMPT_STATE, T)
  assert.deepEqual(decidePrompt('denied', null, dismissed, T + DAY), { action: 'none' })
  assert.deepEqual(decidePrompt('denied', null, dismissed, T + COOLDOWN_MS + 1), { action: 'show_settings_banner' })
  assert.deepEqual(decidePrompt('undetermined', 'first_message', EMPTY_PROMPT_STATE, T, true), { action: 'show_settings_banner' }) // Android: OS won't ask again
})

test('permission: persisted state is parsed defensively', () => {
  assert.deepEqual(parsePromptState('not json'), EMPTY_PROMPT_STATE)
  assert.deepEqual(parsePromptState(null), EMPTY_PROMPT_STATE)
  const s = parsePromptState(JSON.stringify({ declines: 2, lastDeclinedAt: 5, usedMoments: ['first_post', 'bogus'], bannerDismissedAt: 'x' }))
  assert.equal(s.declines, 2); assert.deepEqual(s.usedMoments, ['first_post']); assert.equal(s.bannerDismissedAt, null)
})

/* ---------------- sections (§6.1) ---------------- */

const NOW = new Date(2026, 11, 22, 15, 0).getTime()
const row = (id, type, daysAgo, unread, h = 9) => ({ id, type, updatedAt: new Date(2026, 11, 22 - daysAgo, h).getTime(), unread })

test('sections: New (unread) first, then Today, This week, Earlier; empty sections are dropped', () => {
  const rows = [row('a', 'social.like', 0, false), row('b', 'social.like', 0, true), row('c', 'social.follow', 3, false), row('d', 'chat.message', 20, false)]
  assert.deepEqual(buildSections(rows, NOW).map(s => [s.key, s.rows.map(r => r.id)]), [['new', ['b']], ['today', ['a']], ['week', ['c']], ['earlier', ['d']]])
  assert.deepEqual(buildSections([row('a', 'social.like', 0, false)], NOW).map(s => s.key), ['today'])
})

test('sections: day boundaries — 6 days is this week, 7 days is earlier; unread beats age', () => {
  assert.equal(sectionOf(row('a', 'x', 6, false), NOW), 'week')
  assert.equal(sectionOf(row('a', 'x', 7, false), NOW), 'earlier')
  assert.equal(sectionOf(row('a', 'x', 40, true), NOW), 'new')
})

test('sections: newest-updated first inside a section (an aggregated row that got a new actor moves up)', () => {
  const s = buildSections([row('old', 'social.like', 0, true, 8), row('fresh', 'social.like', 0, true, 14)], NOW)
  assert.deepEqual(s[0].rows.map(r => r.id), ['fresh', 'old'])
})

test('sections: filter chips apply before sectioning', () => {
  const rows = [row('l', 'social.like', 0, true), row('f', 'social.follow', 0, true), row('s', 'share.received', 0, true)]
  assert.deepEqual(buildSections(rows, NOW, 'followers').flatMap(s => s.rows.map(r => r.id)), ['f'])
  assert.deepEqual(buildSections(rows, NOW, 'shares').flatMap(s => s.rows.map(r => r.id)), ['s'])
  assert.deepEqual(buildSections(rows, NOW, 'interactions').flatMap(s => s.rows.map(r => r.id)), ['l'])
  assert.equal(buildSections(rows, NOW, 'all').flatMap(s => s.rows).length, 3)
})

/* ---------------- seen tracker (§6.5) ---------------- */

test('seen: a row becomes due only after 1 s of continuous visibility, once', () => {
  const t = new SeenTracker()
  t.setVisible(['a', 'b'], 0)
  assert.deepEqual(t.due(500), [])
  assert.deepEqual(t.due(1000).sort(), ['a', 'b'])
  t.setVisible(['a', 'b'], 1100)
  assert.deepEqual(t.due(5000), [])                    // already reported: never again
})

test('seen: a row that scrolls away before 1 s loses its timer', () => {
  const t = new SeenTracker()
  t.setVisible(['a'], 0)
  t.setVisible([], 600)
  t.setVisible(['a'], 700)
  assert.deepEqual(t.due(1200), [])                    // timer restarted at 700
  assert.deepEqual(t.due(1700), ['a'])
})

test('seen: nextDueIn schedules a single timer for the earliest pending row', () => {
  const t = new SeenTracker()
  assert.equal(t.nextDueIn(0), null)
  t.setVisible(['a'], 0); t.setVisible(['a', 'b'], 400)
  assert.equal(t.nextDueIn(500), 500)
  assert.equal(t.nextDueIn(5000), 0)
})

test('tab badge: unseen count, capped at 99+, hidden at zero', () => {
  assert.equal(badgeLabel(0), null); assert.equal(badgeLabel(7), '7'); assert.equal(badgeLabel(99), '99'); assert.equal(badgeLabel(100), '99+'); assert.equal(badgeLabel(-3), null)
})

test('every catalogue type has a real sentence in every language (none falls back to "generic")', () => {
  for (const [name, tr, lang, names] of [['en', tEn, 'en', ['A']], ['ar', tAr, 'ar', ['أ']], ['ckb', tCkb, 'ckb', ['ئا']]]) {
    const generic = notificationLine(tr, lang, 'unheard.of', names, 1)
    for (const type of Object.keys(CATALOGUE)) {
      assert.notEqual(notificationLine(tr, lang, type, names, 1), generic, `${name}: ${type}`)
    }
  }
})
