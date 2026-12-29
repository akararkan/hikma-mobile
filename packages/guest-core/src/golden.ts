// golden.ts — prints golden.json: the answers the Spring Boot port must reproduce byte for byte, and the visibility cases the SQL test checks.
// Run: node out/golden.js > golden.json
import {
  GUEST, MEMBER, GATED_ACTIONS, OPEN_ACTIONS, decideAction, parseRoute, sanitizeReturnTo, accessFor, resolveLanding, buildIntent, parseIntent, planReplay,
  NUDGE, NUDGE_START, onReelViewed, onNudgeDismissed, isValidGuestId, generateGuestId, topicsFromWatch, ownerGuestVisible, itemGuestVisible, itemIndexable,
  toPublicProfile, decideGuestBudget, slidingWindow, cachePolicy, stripViewerFields, ROUTES, INTENT_TTL_MS,
  type OwnerRow, type ItemRow, type Target, type NudgeState, type Endpoint, type BudgetKind,
} from './guest.js';

const NOW = Date.UTC(2026, 11, 29, 12, 0, 0);
const out: Record<string, unknown> = { now: NOW };

// actions: every known action for both kinds of session, with a valid target, plus bad ones
const goodTarget: Record<string, Target | null> = {};
for (const [a, r] of Object.entries(GATED_ACTIONS)) goodTarget[a] = r.kinds.length ? { kind: r.kinds[0]!, id: 'x1' } : null;
out.actions = [...Object.keys(GATED_ACTIONS), ...OPEN_ACTIONS, 'delete_account', 'toString', ''].flatMap(a =>
  [GUEST, MEMBER].map(s => ({ action: a, signedIn: s.signedIn, target: goodTarget[a] ?? null, decision: decideAction(s, a, goodTarget[a] ?? null) })));
out.badTargets = [['like', null], ['like', { kind: 'profile', id: 'u1' }], ['like', { kind: 'reel', id: '../x' }], ['create', { kind: 'post', id: 'p1' }]].flatMap(([a, t]) =>
  [GUEST, MEMBER].map(s => ({ action: a, signedIn: s.signedIn, target: t, decision: decideAction(s, a as string, t as Target | null) })));

// routes
const routeInputs = ['/reels', '/reels/r1', '/reels/r1?focus=comment&x=1', '/p/abc', '/p/%61bc', '/u/aso.karim', '/u/ADMIN', '/u/a..b', '/tags/%D9%86%D8%A8%D8%B1%D8%A7%D8%B3', '/tags/نبراس', '/shop/9', '/store/9', '/about',
  '/u/aso.karim/followers', '/chats/7', '/me', '//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', '/reels/..', '/p/%2F%2Fevil.example', '/reels#x', '/login', '', '/unknown'];
out.routes = routeInputs.map(r => ({ input: r, parsed: parseRoute(r), sanitized: sanitizeReturnTo(r), guest: accessFor(GUEST, r), member: accessFor(MEMBER, r) }));
out.landing = [
  { session: GUEST }, { session: GUEST, lastTab: 'chats' }, { session: GUEST, deepLink: '/reels/r9' }, { session: GUEST, deepLink: '/chats/3' }, { session: GUEST, deepLink: '//evil.example' },
  { session: MEMBER }, { session: MEMBER, lastTab: 'explore' }, { session: MEMBER, lastTab: 'nope' }, { session: MEMBER, deepLink: '/chats/3' }, { session: MEMBER, deepLink: 'https://evil.example', lastTab: 'me' },
].map(i => ({ input: i, path: resolveLanding(i) }));

// intents
const mk = (a: string, t: Target | null, rt: string) => buildIntent(a, t, rt, NOW);
out.intents = [
  ['like', { kind: 'reel', id: 'r1' }, '/reels/r1?utm=x'], ['follow', { kind: 'profile', id: 'u1' }, '/u/aso.karim'], ['save', { kind: 'product', id: 'x1' }, '/shop/x1'], ['comment_like', { kind: 'comment', id: 'c1' }, '/p/p1'],
  ['comment', { kind: 'post', id: 'p1' }, '/p/p1'], ['reply', { kind: 'comment', id: 'c1' }, '/p/p1'], ['message', { kind: 'profile', id: 'u1' }, '/u/aso.karim'], ['add_to_cart', { kind: 'product', id: 'x1' }, '/shop/x1'],
  ['buy', { kind: 'product', id: 'x1' }, '/shop/x1'], ['block', { kind: 'profile', id: 'u1' }, '/u/aso.karim'], ['create', null, '/create'], ['like', { kind: 'reel', id: 'r1' }, 'https://evil.example'],
  ['like', { kind: 'profile', id: 'u1' }, '/'], ['delete_account', null, '/'],
].map(([a, t, rt]) => { const r = mk(a as string, t as Target | null, rt as string); return { action: a, target: t, returnTo: rt, built: r, plan: r.ok ? planReplay(r.value) : null }; });
const good = (mk('follow', { kind: 'profile', id: 'u1' }, '/u/aso.karim') as { ok: true; value: unknown }).value as Record<string, unknown>;
out.intentParse = [
  { name: 'good', raw: good, now: NOW + 1000 }, { name: 'expired', raw: good, now: NOW + INTENT_TTL_MS + 1 }, { name: 'last ms', raw: good, now: NOW + INTENT_TTL_MS }, { name: 'future', raw: { ...good, createdAt: NOW + 61_000 }, now: NOW },
  { name: 'skew edge', raw: { ...good, createdAt: NOW + 60_000 }, now: NOW }, { name: 'bad version', raw: { ...good, v: 2 }, now: NOW }, { name: 'bad action', raw: { ...good, action: 'toString' }, now: NOW },
  { name: 'bad target', raw: { ...good, target: { kind: 'reel', id: 'r1' } }, now: NOW }, { name: 'open redirect', raw: { ...good, returnTo: 'https://evil.example' }, now: NOW },
  { name: 'query on returnTo', raw: { ...good, returnTo: '/u/aso.karim?utm=1' }, now: NOW }, { name: 'extra keys', raw: { ...good, token: 's', admin: true }, now: NOW }, { name: 'not an object', raw: 'x', now: NOW },
].map(c => ({ ...c, result: parseIntent(c.raw, c.now) }));

// nudge: a 70-reel session at 20 s per reel, then the dismissal back-off, then the optional hard wall
const session = (n: number, cfg = NUDGE, start: NudgeState = NUDGE_START, today = '2026-12-29', t0 = NOW, step = 20_000, dismissAfterEachSoft = false) => {
  let s = start; let t = t0; const shown: Array<[number, string]> = [];
  for (let i = 1; i <= n; i++) { const r = onReelViewed(s, today, t, cfg); s = r.state; if (r.show !== 'none') { shown.push([i, r.show]); if (dismissAfterEachSoft && r.show === 'soft') s = onNudgeDismissed(s); } t += step; }
  return { shown, final: s };
};
out.nudge = {
  plain: session(70), dismissing: session(150, NUDGE, NUDGE_START, '2026-12-29', NOW, 20_000, true), fastThenCooldown: session(30, NUDGE, NUDGE_START, '2026-12-29', NOW, 1_000),
  hardWall: session(60, { ...NUDGE, hardWallPerDay: 50 }), nextDay: onReelViewed(session(60, { ...NUDGE, hardWallPerDay: 50 }).final, '2026-12-30', NOW + 86_400_000, { ...NUDGE, hardWallPerDay: 50 }),
};

// guest id
const bytes = (f: (i: number) => number) => Uint8Array.from({ length: 16 }, (_, i) => f(i));
out.guestId = { generated: [generateGuestId(bytes(i => i * 17)), generateGuestId(new Uint8Array(16)), generateGuestId(new Uint8Array(16).fill(255)), generateGuestId(new Uint8Array(15))],
  valid: ['AAAAAAAAAAAAAAAAAAAAAA', 'a'.repeat(21), 'a'.repeat(22), 'a'.repeat(21) + '=', ''].map(s => ({ s, valid: isValidGuestId(s) })) };

// topics
const ev = (tags: string[], w: number, d = 10_000) => ({ tags, watchedMs: w, durationMs: d });
out.topics = [
  [ev(['Food'], 9000), ev(['food'], 10_000), ev(['music'], 10_000), ev(['music'], 4000)], [ev(['b'], 20_000), ev(['b'], 20_000), ev(['c'], 50_000), ev(['c'], 50_000)],
  [ev(['b'], 10_000), ev(['a'], 10_000), ev(['a'], 10_000), ev(['b'], 10_000)], [ev(['a', 'a', 'A'], 10_000), ev(['a'], 10_000)], [ev(['نبراس'], 10_000), ev([' نبراس '], 10_000)],
  [ev(['e\u0301'], 10_000), ev(['\u00e9'], 10_000)], [ev(['a'], 10_000, 0), ev(['a'], 10_000, 0)], [],
].map(events => ({ events, topics: topicsFromWatch(events) }));

// visibility: one good case, every single deviation, and every owner deviation crossed with every item deviation
const OWNER: OwnerRow = { suspended: false, deleted: false, isPrivate: false, guestVisible: true, ageGroup: 'adult', flagged: false, searchIndexable: true };
const ITEM: ItemRow = { kind: 'reel', status: 'published', moderation: 'clean', audience: 'everyone', ageRestricted: false, publishedAt: -1000, expiresAt: null, deleted: false, noindex: false };
const ownerDev: Array<[string, Partial<OwnerRow>]> = [['suspended', { suspended: true }], ['deleted', { deleted: true }], ['private', { isPrivate: true }], ['opted out', { guestVisible: false }], ['minor', { ageGroup: 'minor' }], ['flagged', { flagged: true }], ['not indexable', { searchIndexable: false }]];
const postDev: Array<[string, Partial<ItemRow>]> = [['pending', { status: 'pending' }], ['rejected', { status: 'rejected' }], ['removed', { status: 'removed' }], ['draft', { status: 'draft' }], ['nsfw', { moderation: 'nsfw' }], ['unknown moderation', { moderation: 'unknown' }],
  ['followers only', { audience: 'followers' }], ['private audience', { audience: 'private' }], ['age restricted', { ageRestricted: true }], ['not published', { publishedAt: null }], ['scheduled', { publishedAt: 1000 }], ['published now', { publishedAt: 0 }],
  ['expired', { expiresAt: -1000 }], ['expires now', { expiresAt: 0 }], ['expires later', { expiresAt: 1000 }], ['deleted', { deleted: true }], ['noindex', { noindex: true }], ['post kind', { kind: 'post' }], ['product status on a post', { status: 'active' }]];
const productDev: Array<[string, Partial<ItemRow>]> = [['active', { status: 'active' }], ['sold out', { status: 'sold_out' }], ['draft', { status: 'draft' }], ['removed', { status: 'removed' }], ['published (not a product status)', { status: 'published' }], ['nsfw', { moderation: 'nsfw' }],
  ['age restricted', { ageRestricted: true }], ['scheduled', { publishedAt: 1000 }], ['expired', { expiresAt: -1000 }], ['deleted', { deleted: true }], ['noindex', { noindex: true }]];
type Case = { name: string; owner: OwnerRow; item: ItemRow; visible: boolean; indexable: boolean; ownerVisible: boolean };
const cases: Case[] = [];
const add = (name: string, o: Partial<OwnerRow>, i: Partial<ItemRow>, base: Partial<ItemRow> = {}) => {
  const owner = { ...OWNER, ...o }; const item = { ...ITEM, ...base, ...i } as ItemRow; const abs = { ...item, publishedAt: item.publishedAt === null ? null : NOW + item.publishedAt * 1000, expiresAt: item.expiresAt === null ? null : NOW + item.expiresAt * 1000 };
  cases.push({ name, owner, item, visible: itemGuestVisible(abs, owner, NOW), indexable: itemIndexable(abs, owner, NOW), ownerVisible: ownerGuestVisible(owner) });
};
add('good reel', {}, {}); add('good product', {}, { status: 'active' }, { kind: 'product' });
for (const [n, o] of ownerDev) add(`owner ${n}`, o, {});
for (const [n, i] of postDev) add(`reel ${n}`, {}, i);
for (const [n, i] of productDev) add(`product ${n}`, {}, i, { kind: 'product', status: 'active' });
for (const [on, o] of ownerDev) for (const [pn, i] of postDev) add(`owner ${on} + reel ${pn}`, o, i);
for (const [on, o] of ownerDev) for (const [pn, i] of productDev) add(`owner ${on} + product ${pn}`, o, i, { kind: 'product', status: 'active' });
out.visibility = cases;
out.visibilityCounts = { cases: cases.length, visible: cases.filter(c => c.visible).length, indexable: cases.filter(c => c.indexable).length, ownerVisible: cases.filter(c => c.ownerVisible).length };

// public profile
const ROW = { id: 'u1', username: 'aso.karim', displayName: 'Aso  Karim', avatarUrl: 'https://cdn.example.test/a.jpg', bio: 'Hello\nworld', verified: true, followersCount: 10, followingCount: 5, postsCount: 3,
  suspended: false, deleted: false, isPrivate: false, guestVisible: true, ageGroup: 'adult', flagged: false, searchIndexable: true, phone: '+9647501234567', phoneHmac: 'dead', birthDate: '2001-02-03', email: 'a@b.test' };
out.profiles = [{}, { suspended: true }, { isPrivate: true }, { ageGroup: 'minor' }, { guestVisible: false }, { id: '../x' }, { username: 'ADMIN' }, { avatarUrl: 'http://x.test/a.jpg' }, { displayName: 'x'.repeat(100) }, { bio: 'a\u202Eb\u0000c' }, { followersCount: -1, followingCount: 1.5, postsCount: '3' }, { verified: 'true' }] // security-scan-ignore: a hostile test input (an http: picture address the core must refuse); it is never fetched
  .map(p => ({ patch: p, result: toPublicProfile({ ...ROW, ...p }) }));

// budgets
const seq = (kind: BudgetKind, device: boolean, n: number, step: number) => {
  let ip: readonly number[] = []; let dev: readonly number[] | null = device ? [] : null; const allowed: number[] = []; let last = 0;
  for (let i = 0; i < n; i++) { const r = decideGuestBudget(kind, ip, dev, NOW + i * step); ip = r.ipStamps; dev = r.deviceStamps; if (r.allowed) allowed.push(i); last = r.retryAfterMs; }
  return { allowedCount: allowed.length, firstRefused: allowed.length < n ? (Array.from({ length: n }, (_, i) => i).find(i => !allowed.includes(i)) ?? null) : null, lastRetryAfterMs: last };
};
out.budgets = { page: seq('page', true, 100, 100), pageNoDevice: seq('page', false, 100, 100), search: seq('search', true, 50, 100), window: [0, 1, 2, 3, 4, 5].map(i => slidingWindow([NOW, NOW + 1, NOW + 2], NOW + i * 500, 3, 1000)) };

// cache and viewer fields
const endpoints: Endpoint[] = ['reels_page', 'reel', 'post', 'profile', 'profile_posts', 'products', 'product', 'tag', 'comments', 'search', 'sitemap'];
out.cache = endpoints.flatMap(e => [false, true].map(c => ({ endpoint: e, credentials: c, policy: cachePolicy(e, c) })));
out.strip = [{ id: 'p1', likedByMe: true, owner: { id: 'u1', followedByMe: true, name: 'x' }, comments: [{ id: 'c1', canComment: true, replies: [{ id: 'c2', myVote: 1 }] }], n: 3 }].map(i => ({ input: i, output: stripViewerFields(i) }));
out.routeTable = ROUTES.map(r => ({ screen: r.screen, seg: r.seg.map(s => (typeof s === 'string' ? s : `<${s.source}>`)), open: r.open }));
process.stdout.write(JSON.stringify(out, null, 1) + '\n');
