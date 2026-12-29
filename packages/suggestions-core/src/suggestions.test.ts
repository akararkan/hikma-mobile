import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_POLICY, DEFAULT_WEIGHTS, NOTIF_RULES, ineligibleReason, relationScore, isFamous, famousScore, reasonOf,
  buildSuggestions, inQuietHours, quietEndsAt, decideNotification, groupFollowEvents,
  type Candidate, type NotifContext, type NotifKind,
} from './suggestions.js';

const NOW = Date.UTC(2026, 11, 27, 12, 0, 0);          // 27 Dec 2026 12:00 UTC = 15:00 in Baghdad
const DAY = 86_400_000;
const base: Candidate = {
  id: 'u1', mutualCount: 0, inViewerContacts: false, interactions28d: 0, followsViewer: false, sameRegion: false, sharedInterests: 0,
  followerCount: 50, accountAgeDays: 200, postsLast30d: 5, engagementRate: 0.05, verified: false, hasActiveStory: false, reportCount30d: 0, hasAvatar: true,
  isSelf: false, blockedEitherWay: false, alreadyFollowing: false, requestPending: false, suspended: false, optedOut: false,
  ageGroupMismatch: false, dismissedAtMs: null, hiddenForever: false,
};
const c = (o: Partial<Candidate>): Candidate => ({ ...base, ...o });

// ── eligibility ──
test('every exclusion blocks a suggestion, with its own reason', () => {
  assert.equal(ineligibleReason(c({}), NOW), null);
  const cases: Array<[Partial<Candidate>, string]> = [
    [{ isSelf: true }, 'self'], [{ blockedEitherWay: true }, 'blocked'], [{ alreadyFollowing: true }, 'already_following'],
    [{ requestPending: true }, 'request_pending'], [{ suspended: true }, 'suspended'], [{ optedOut: true }, 'opted_out'],
    [{ ageGroupMismatch: true }, 'age_group'], [{ hiddenForever: true }, 'hidden_forever'], [{ reportCount30d: 3 }, 'reported'],
    [{ accountAgeDays: 0 }, 'too_new'], [{ hasAvatar: false, postsLast30d: 0, followerCount: 0 }, 'empty_profile'],
  ];
  for (const [o, why] of cases) assert.equal(ineligibleReason(c(o), NOW), why, why);
});
test('reports: 2 are tolerated, 3 are not', () => {
  assert.equal(ineligibleReason(c({ reportCount30d: 2 }), NOW), null);
  assert.equal(ineligibleReason(c({ reportCount30d: 3 }), NOW), 'reported');
});
test('dismissed: hidden for 60 days, back on day 60', () => {
  assert.equal(ineligibleReason(c({ dismissedAtMs: NOW - 59 * DAY }), NOW), 'dismissed');
  assert.equal(ineligibleReason(c({ dismissedAtMs: NOW - 60 * DAY }), NOW), null);
  assert.equal(ineligibleReason(c({ dismissedAtMs: NOW - 1000 * DAY }), NOW), null);
});
test('blocked wins over every other reason (privacy first)', () => {
  assert.equal(ineligibleReason(c({ blockedEitherWay: true, alreadyFollowing: true, isSelf: false }), NOW), 'blocked');
  assert.equal(ineligibleReason(c({ isSelf: true, blockedEitherWay: true }), NOW), 'self');
});
test('a brand-new account with an avatar is "too_new" only before 1 day', () => {
  assert.equal(ineligibleReason(c({ accountAgeDays: 1 }), NOW), null);
});

// ── scoring ──
test('more mutual followers = higher score, with diminishing returns', () => {
  const s = [0, 1, 2, 5, 20].map(n => relationScore(c({ mutualCount: n })));
  for (let i = 1; i < s.length; i++) assert.ok(s[i]! > s[i - 1]!);
  assert.ok(s[1]! - s[0]! > (s[4]! - s[3]!) / 5);                     // not linear: 15 more mutuals add less than 15x the first one
  assert.ok(relationScore(c({ mutualCount: 1000 })) < 3 * DEFAULT_WEIGHTS.mutual * Math.log(1001));
});
test('weights are applied one by one', () => {
  const z = relationScore(c({ followerCount: 0 }));
  assert.equal(relationScore(c({ followerCount: 0, inViewerContacts: true })) - z, DEFAULT_WEIGHTS.contact);
  assert.equal(relationScore(c({ followerCount: 0, followsViewer: true })) - z, DEFAULT_WEIGHTS.followsYou);
  assert.equal(relationScore(c({ followerCount: 0, sameRegion: true })) - z, DEFAULT_WEIGHTS.region);
  assert.equal(relationScore(c({ followerCount: 0, hasActiveStory: true })) - z, DEFAULT_WEIGHTS.story);
  assert.ok(Math.abs(relationScore(c({ followerCount: 0, mutualCount: 3 })) - z - DEFAULT_WEIGHTS.mutual * Math.log(4)) < 1e-9);
  assert.ok(Math.abs(relationScore(c({ followerCount: 0, interactions28d: 3 })) - z - DEFAULT_WEIGHTS.interaction * Math.log(4)) < 1e-9);
});
test('shared interests are capped; bad numbers never break the score', () => {
  const z = relationScore(c({}));
  assert.ok(Math.abs(relationScore(c({ sharedInterests: 50 })) - z - DEFAULT_WEIGHTS.interest * DEFAULT_WEIGHTS.interestCap) < 1e-9);
  assert.ok(Number.isFinite(relationScore(c({ mutualCount: NaN, followerCount: -5, sharedInterests: -2 }))));
  assert.equal(relationScore(c({ mutualCount: NaN })), relationScore(c({ mutualCount: 0 })));
});
test('popularity alone cannot beat a real connection', () => {
  const star = relationScore(c({ followerCount: 5_000_000 }));
  const friend = relationScore(c({ followerCount: 20, mutualCount: 3 }));
  assert.ok(friend > star);
});

// ── famous ──
test('famous: needs followers, age, activity and real engagement', () => {
  const f = c({ followerCount: 5000, accountAgeDays: 90, postsLast30d: 10, engagementRate: 0.04 });
  assert.equal(isFamous(f), true);
  assert.equal(isFamous({ ...f, followerCount: 999 }), false);
  assert.equal(isFamous({ ...f, followerCount: 1000 }), true);
  assert.equal(isFamous({ ...f, accountAgeDays: 29 }), false);
  assert.equal(isFamous({ ...f, accountAgeDays: 30 }), true);
  assert.equal(isFamous({ ...f, postsLast30d: 3 }), false);
  assert.equal(isFamous({ ...f, postsLast30d: 4 }), true);
  assert.equal(isFamous({ ...f, engagementRate: 0.0099 }), false);
  assert.equal(isFamous({ ...f, engagementRate: 0.01 }), true);
});
test('famousScore: reach, engagement, activity and verification all help; engagement is capped', () => {
  const f = c({ followerCount: 5000, postsLast30d: 10, engagementRate: 0.04 });
  const s = famousScore(f);
  assert.ok(famousScore({ ...f, followerCount: 50_000 }) > s);
  assert.ok(famousScore({ ...f, engagementRate: 0.08 }) > s);
  assert.ok(famousScore({ ...f, postsLast30d: 20 }) > s);
  assert.equal(famousScore({ ...f, verified: true }) - s, 2);
  assert.equal(famousScore({ ...f, engagementRate: 0.2 }), famousScore({ ...f, engagementRate: 0.9 }));
  assert.equal(famousScore({ ...f, postsLast30d: 30 }), famousScore({ ...f, postsLast30d: 300 }));
  assert.ok(Number.isFinite(famousScore({ ...f, engagementRate: -1, followerCount: NaN })));
});

// ── reasons ──
test('reason label priority and no leak', () => {
  assert.deepEqual(reasonOf(c({ inViewerContacts: true, mutualCount: 4 }), true), { key: 'in_contacts' });
  assert.deepEqual(reasonOf(c({ mutualCount: 4, followsViewer: true }), true), { key: 'mutual', count: 4 });
  assert.deepEqual(reasonOf(c({ followsViewer: true, interactions28d: 2 }), true), { key: 'follows_you' });
  assert.deepEqual(reasonOf(c({ interactions28d: 2, sharedInterests: 1 }), true), { key: 'engaged' });
  assert.deepEqual(reasonOf(c({ sharedInterests: 2 }), true), { key: 'interest' });
  assert.deepEqual(reasonOf(c({}), true), { key: 'popular' });
  assert.deepEqual(reasonOf(c({ sameRegion: true }), false), { key: 'near_you' });
});

// ── building the list ──
const mk = (id: string, o: Partial<Candidate> = {}): Candidate => c({ id, ...o });
const opts = { limit: 10, famousEvery: 4, maxPerReason: 6, nowMs: NOW };
test('ineligible accounts never appear, whatever their score', () => {
  const list = buildSuggestions([
    mk('good', { mutualCount: 1 }), mk('blocked', { mutualCount: 99, blockedEitherWay: true }), mk('followed', { mutualCount: 50, alreadyFollowing: true }),
    mk('dismissed', { mutualCount: 50, dismissedAtMs: NOW - DAY }), mk('private-opt-out', { mutualCount: 50, optedOut: true }), mk('kid', { mutualCount: 50, ageGroupMismatch: true }),
  ], opts);
  assert.deepEqual(list.map(s => s.id), ['good']);
});
test('people are ordered by score; ties are stable by id; same input = same output', () => {
  const input = [mk('b', { mutualCount: 2 }), mk('a', { mutualCount: 2 }), mk('c', { mutualCount: 5 }), mk('d', { mutualCount: 1 })];
  const out = buildSuggestions(input, { ...opts, famousEvery: 0 });
  assert.deepEqual(out.map(s => s.id), ['c', 'a', 'b', 'd']);
  assert.deepEqual(buildSuggestions([...input].reverse(), { ...opts, famousEvery: 0 }), out);
});
test('every 4th slot is a famous account when one is available', () => {
  const people = Array.from({ length: 8 }, (_, i) => mk(`p${i}`, { mutualCount: 10 - i }));
  const stars = ['s1', 's2'].map((id, i) => mk(id, { followerCount: 100_000 - i * 1000, engagementRate: 0.05, postsLast30d: 20 }));
  const out = buildSuggestions([...people, ...stars], { ...opts, limit: 9, maxPerReason: 99 });
  assert.equal(out[3]!.id, 's1'); assert.equal(out[7]!.id, 's2');
  assert.deepEqual(out.filter(s => s.famous && !stars.some(x => x.id === s.id)).length, 0);
  assert.equal(new Set(out.map(s => s.id)).size, out.length);
});
test('no famous accounts: the slot goes to a person; famousEvery 0 turns the mix off', () => {
  const people = Array.from({ length: 5 }, (_, i) => mk(`p${i}`, { mutualCount: 9 - i }));
  assert.equal(buildSuggestions(people, { ...opts, limit: 5 }).length, 5);
  const star = mk('star', { followerCount: 90_000, engagementRate: 0.05, postsLast30d: 20 });
  assert.ok(!buildSuggestions([...people, star], { ...opts, limit: 8, famousEvery: 0 }).slice(0, 5).some(s => s.id === 'star'));
});
test('an account that is both a friend-of-friend and famous appears once', () => {
  const both = mk('both', { mutualCount: 3, followerCount: 80_000, engagementRate: 0.05, postsLast30d: 20 });
  const out = buildSuggestions([both, mk('x', { mutualCount: 1 })], { ...opts, limit: 5 });
  assert.equal(out.filter(s => s.id === 'both').length, 1);
});
test('one reason cannot fill the whole list', () => {
  const same = Array.from({ length: 8 }, (_, i) => mk(`m${i}`, { mutualCount: 5 }));
  const other = Array.from({ length: 4 }, (_, i) => mk(`i${i}`, { sharedInterests: 1 }));
  const out = buildSuggestions([...same, ...other], { ...opts, limit: 10, famousEvery: 0, maxPerReason: 3 });
  assert.equal(out.filter(s => s.reason.key === 'mutual').length, 3);
  assert.equal(out.filter(s => s.reason.key === 'interest').length, 3);
  assert.equal(out.length, 6);
});
test('limit is respected and 0 gives an empty list', () => {
  const many = Array.from({ length: 30 }, (_, i) => mk(`p${i}`, { mutualCount: i + 1 }));
  assert.equal(buildSuggestions(many, { ...opts, limit: 12, maxPerReason: 99 }).length, 12);
  assert.equal(buildSuggestions(many, { ...opts, limit: 0 }).length, 0);
});
test('a stranger with no connection is not shown as a person suggestion (only as famous when it qualifies)', () => {
  const out = buildSuggestions([mk('nobody', {})], { ...opts, famousEvery: 0 });
  assert.equal(out.length, 0);
});
test('hasActiveStory is passed through for the story ring', () => {
  const out = buildSuggestions([mk('s', { mutualCount: 2, hasActiveStory: true })], opts);
  assert.equal(out[0]!.hasActiveStory, true);
});

// ── quiet hours ──
test('quiet hours across midnight, in the user time zone (Baghdad = UTC+3)', () => {
  const at = (h: number, m = 0) => Date.UTC(2026, 11, 27, h - 3, m);          // local hour h in Baghdad
  assert.equal(inQuietHours(at(15), 180, 22, 8), false);
  assert.equal(inQuietHours(at(22), 180, 22, 8), true);
  assert.equal(inQuietHours(at(21, 59), 180, 22, 8), false);
  assert.equal(inQuietHours(at(2), 180, 22, 8), true);
  assert.equal(inQuietHours(at(7, 59), 180, 22, 8), true);
  assert.equal(inQuietHours(at(8), 180, 22, 8), false);
  assert.equal(inQuietHours(at(3), 180, 1, 5), true);            // window inside one day
  assert.equal(inQuietHours(at(6), 180, 1, 5), false);
  assert.equal(inQuietHours(at(5), 180, 1, 5), false);           // the end hour is outside
  assert.equal(inQuietHours(at(1), 180, 1, 5), true);            // the start hour is inside
  assert.equal(inQuietHours(at(3), 180, 9, 9), false);           // equal hours = no quiet time
  assert.equal(inQuietHours(Date.UTC(2026, 11, 27, 22, 0), -300, 22, 8), false);   // 17:00 in New York
  assert.equal(inQuietHours(Date.UTC(2026, 11, 27, 5, 0), 540, 22, 8), false);     // 14:00 in Tokyo
});
test('quietEndsAt: the next 08:00 local, never in the past', () => {
  const at = (h: number, m = 0) => Date.UTC(2026, 11, 27, h - 3, m);
  assert.equal(quietEndsAt(at(23), 180, 8), at(8) + 86_400_000);
  assert.equal(quietEndsAt(at(2), 180, 8), at(8));
  assert.equal(quietEndsAt(at(8), 180, 8), at(8) + 86_400_000);
  assert.equal(quietEndsAt(at(7, 59), 180, 8), at(8));
});

// ── notification decisions ──
const ctx = (o: Partial<NotifContext> = {}): NotifContext => ({
  nowMs: NOW, tzOffsetMinutes: 180, quietStartHour: 22, quietEndHour: 8,
  enabled: { follow_back: true, friend_joined: true, weekly_suggestions: true, popular_pick: true },
  appOpenNow: false, sentLast24h: 0, lastSentMs: {}, sentThisMonth: {}, eventAgeMs: 0, ...o,
});
test('daytime, nothing sent before: send', () => {
  for (const k of ['follow_back', 'friend_joined', 'weekly_suggestions', 'popular_pick'] as NotifKind[])
    assert.deepEqual(decideNotification(k, ctx()), { action: 'send' }, k);
});
test('a switched-off kind is never sent, the others still are', () => {
  const e = { follow_back: true, friend_joined: false, weekly_suggestions: true, popular_pick: true };
  assert.deepEqual(decideNotification('friend_joined', ctx({ enabled: e })), { action: 'skip', why: 'disabled' });
  assert.deepEqual(decideNotification('weekly_suggestions', ctx({ enabled: e })), { action: 'send' });
});
test('one suggestion-type push per day, but follow_back is not counted', () => {
  assert.deepEqual(decideNotification('weekly_suggestions', ctx({ sentLast24h: 1 })), { action: 'skip', why: 'cap' });
  assert.deepEqual(decideNotification('friend_joined', ctx({ sentLast24h: 1 })), { action: 'skip', why: 'cap' });
  assert.deepEqual(decideNotification('follow_back', ctx({ sentLast24h: 5 })), { action: 'send' });
});
test('cooldown per kind and monthly cap', () => {
  assert.deepEqual(decideNotification('weekly_suggestions', ctx({ lastSentMs: { weekly_suggestions: NOW - 6 * DAY } })), { action: 'skip', why: 'cooldown' });
  assert.deepEqual(decideNotification('weekly_suggestions', ctx({ lastSentMs: { weekly_suggestions: NOW - 7 * DAY } })), { action: 'send' });
  assert.deepEqual(decideNotification('weekly_suggestions', ctx({ lastSentMs: { weekly_suggestions: NOW - 6.5 * DAY } })), { action: 'send' });   // exactly at the cooldown
  assert.deepEqual(decideNotification('weekly_suggestions', ctx({ lastSentMs: { weekly_suggestions: NOW - 6.5 * DAY + 1 } })), { action: 'skip', why: 'cooldown' });
  assert.deepEqual(decideNotification('popular_pick', ctx({ sentThisMonth: { popular_pick: 2 } })), { action: 'skip', why: 'cap' });
  assert.deepEqual(decideNotification('popular_pick', ctx({ sentThisMonth: { popular_pick: 1 } })), { action: 'send' });
  assert.deepEqual(decideNotification('friend_joined', ctx({ lastSentMs: { friend_joined: NOW - 3_600_000 } })), { action: 'skip', why: 'cooldown' });
});
test('app open: show in the app instead of a push', () => {
  assert.deepEqual(decideNotification('friend_joined', ctx({ appOpenNow: true })), { action: 'in_app' });
});
test('quiet hours: defer to the morning, but never defer past the expiry', () => {
  const night = Date.UTC(2026, 11, 27, 21, 0);                                 // 00:00 local
  const d = decideNotification('weekly_suggestions', ctx({ nowMs: night }));
  assert.deepEqual(d, { action: 'defer', untilMs: Date.UTC(2026, 11, 28, 5, 0) });   // 08:00 local
  // follow_back lasts 24 h: a follow 20 h ago and 8 h of quiet left would arrive too late
  assert.deepEqual(decideNotification('follow_back', ctx({ nowMs: night, eventAgeMs: 20 * 3_600_000 })), { action: 'skip', why: 'expired' });
  assert.equal(decideNotification('follow_back', ctx({ nowMs: night, eventAgeMs: 1 * 3_600_000 })).action, 'defer');
});
test('old events expire', () => {
  assert.deepEqual(decideNotification('follow_back', ctx({ eventAgeMs: 25 * 3_600_000 })), { action: 'skip', why: 'expired' });
  assert.deepEqual(decideNotification('friend_joined', ctx({ eventAgeMs: 47 * 3_600_000 })), { action: 'send' });
});
test('rules table matches the documented numbers', () => {
  assert.equal(NOTIF_RULES.maxSuggestionPushesPerDay, 1);
  assert.equal(NOTIF_RULES.maxPerMonth.popular_pick, 2);
  assert.equal(DEFAULT_POLICY.dismissCooldownDays, 60);
});

// ── bundling follow notifications ──
test('follows are bundled: names, others, each person once', () => {
  const t = 1_000_000;
  const g = groupFollowEvents([
    { actorId: 'aso', atMs: t }, { actorId: 'hana', atMs: t - 1000 }, { actorId: 'ali', atMs: t - 2000 },
    { actorId: 'ali', atMs: t - 3000 }, { actorId: 'old', atMs: t - 2 * 3_600_000 },
  ], 600_000);
  assert.deepEqual(g, { actors: ['aso', 'hana'], others: 1 });
  assert.equal(groupFollowEvents([], 1000), null);
  assert.deepEqual(groupFollowEvents([{ actorId: 'a', atMs: 5 }], 1000), { actors: ['a'], others: 0 });
  assert.deepEqual(groupFollowEvents([{ actorId: 'a', atMs: 5 }, { actorId: 'b', atMs: 5 }], 1000, 0), { actors: ['a'], others: 1 });
});
