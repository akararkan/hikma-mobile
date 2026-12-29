import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GUEST, MEMBER, GATED_ACTIONS, OPEN_ACTIONS, isGated, isOpen, decideAction, ROUTES, SCREENS, parseRoute, sanitizeReturnTo, accessFor, resolveLanding,
  INTENT_TTL_MS, buildIntent, parseIntent, planReplay, REEL_VIEW_MIN_MS, countsAsView, NUDGE, NUDGE_START, onReelViewed, onNudgeDismissed,
  isValidGuestId, generateGuestId, topicsFromWatch, ownerGuestVisible, itemGuestVisible, itemIndexable, toPublicProfile, PUBLIC_PROFILE_KEYS,
  GUEST_BUDGETS, slidingWindow, decideGuestBudget, cachePolicy, stripViewerFields, VIEWER_FIELDS, FOCUS, FOCUS_OF, SIGNALS,
  type Route,
  type OwnerRow, type ItemRow, type NudgeState, type Target, type Intent, type Result,
} from './guest.js';

const val = <T>(r: Result<T>): T => { assert.equal(r.ok, true, JSON.stringify(r)); return (r as { value: T }).value; };
const code = <T>(r: Result<T>): string => { assert.equal(r.ok, false, JSON.stringify(r)); return (r as { code: string }).code; };
const NOW = Date.UTC(2026, 11, 29, 12, 0, 0);

// ── actions ──
test('a guest may read, search, share a link and change device settings', () => {
  assert.deepEqual([...OPEN_ACTIONS].sort(), ['copy_link', 'open_info', 'open_login', 'open_signup', 'search', 'set_language', 'set_theme', 'share_link', 'view_comments', 'view_post', 'view_product', 'view_profile', 'view_reel', 'view_store', 'view_tag']);
  for (const a of OPEN_ACTIONS) assert.deepEqual(decideAction(GUEST, a), { kind: 'allow' }, a);
});
test('each gated action shows its own sign-up message', () => {
  const copy = Object.fromEntries(Object.entries(GATED_ACTIONS).map(([a, r]) => [a, r.copy]));
  assert.deepEqual(copy, { like: 'gate.like', comment_like: 'gate.like', follow: 'gate.follow', save: 'gate.save', comment: 'gate.comment', reply: 'gate.comment', share_to_chat: 'gate.share', message: 'gate.message', contact_seller: 'gate.message',
    add_to_cart: 'gate.buy', buy: 'gate.buy', story_view: 'gate.story', create: 'gate.create', report: 'gate.report', block: 'gate.generic', mute: 'gate.generic' });
});
test('a guest is gated on every account action, and the gate remembers what was tried', () => {
  const targets: Record<string, Target | null> = {
    like: { kind: 'reel', id: 'r1' }, comment_like: { kind: 'comment', id: 'c1' }, follow: { kind: 'profile', id: 'u1' }, save: { kind: 'post', id: 'p1' },
    comment: { kind: 'reel', id: 'r1' }, reply: { kind: 'comment', id: 'c1' }, share_to_chat: { kind: 'post', id: 'p1' }, message: { kind: 'profile', id: 'u1' },
    contact_seller: { kind: 'product', id: 'x1' }, add_to_cart: { kind: 'product', id: 'x1' }, buy: { kind: 'product', id: 'x1' }, story_view: { kind: 'profile', id: 'u1' },
    create: null, report: { kind: 'post', id: 'p1' }, block: { kind: 'profile', id: 'u1' }, mute: { kind: 'profile', id: 'u1' },
  };
  assert.deepEqual(Object.keys(targets).sort(), Object.keys(GATED_ACTIONS).sort());
  for (const [a, t] of Object.entries(targets)) {
    const d = decideAction(GUEST, a, t);
    assert.equal(d.kind, 'gate', a);
    if (d.kind === 'gate') { assert.equal(d.action, a); assert.deepEqual(d.target, t); assert.match(d.copy, /^gate\./); }
    assert.deepEqual(decideAction(MEMBER, a, t), { kind: 'allow' }, a);
  }
});
test('unknown actions are refused for everybody (fail closed)', () => {
  for (const s of [GUEST, MEMBER]) for (const a of ['', 'delete_account', 'LIKE', 'constructor', '__proto__', 'toString', 'hasOwnProperty'])
    assert.deepEqual(decideAction(s, a, { kind: 'post', id: 'p1' }), { kind: 'deny', code: 'unknown_action' }, a);
  assert.equal(isGated('toString'), false); assert.equal(isOpen('constructor'), false);
});
test('a wrong or missing target is refused, for guests and members alike', () => {
  for (const s of [GUEST, MEMBER]) {
    assert.deepEqual(decideAction(s, 'like', null), { kind: 'deny', code: 'bad_target' });
    assert.deepEqual(decideAction(s, 'like', { kind: 'profile', id: 'u1' }), { kind: 'deny', code: 'bad_target' });
    assert.deepEqual(decideAction(s, 'like', { kind: 'reel', id: '../x' }), { kind: 'deny', code: 'bad_target' });
    assert.deepEqual(decideAction(s, 'like', { kind: 'reel', id: '' }), { kind: 'deny', code: 'bad_target' });
    assert.deepEqual(decideAction(s, 'like', { kind: 'reel', id: 'a'.repeat(65) }), { kind: 'deny', code: 'bad_target' });
    assert.deepEqual(decideAction(s, 'create', { kind: 'post', id: 'p1' }), { kind: 'deny', code: 'bad_target' });
    assert.equal(decideAction(s, 'like', { kind: 'reel', id: 'a'.repeat(64) }).kind !== 'deny', true);
  }
});
test('only idempotent, reversible actions are ever performed for the person after sign-up', () => {
  const performed = Object.entries(GATED_ACTIONS).filter(([, r]) => r.replay === 'perform').map(([a]) => a).sort();
  assert.deepEqual(performed, ['comment_like', 'follow', 'like', 'save']);
  for (const a of ['buy', 'add_to_cart', 'message', 'contact_seller', 'report', 'block', 'mute', 'create', 'comment', 'reply', 'share_to_chat'] as const)
    assert.notEqual(GATED_ACTIONS[a].replay, 'perform', a);
  assert.equal(GATED_ACTIONS.block.replay, 'none'); assert.equal(GATED_ACTIONS.mute.replay, 'none');
});

// ── routes ──
test('parseRoute: known in-app routes come back canonical', () => {
  const p = (s: string) => parseRoute(s)?.path;
  assert.equal(p('/reels'), '/reels'); assert.equal(p('/reels/r_1-X'), '/reels/r_1-X'); assert.equal(p('/p/abc'), '/p/abc'); assert.equal(p('/u/aso.karim'), '/u/aso.karim');
  assert.equal(p('/tags/%D9%86%D8%A8%D8%B1%D8%A7%D8%B3'), '/tags/%D9%86%D8%A8%D8%B1%D8%A7%D8%B3');      // Arabic tag, percent-encoded
  assert.equal(p('/tags/نبراس'), undefined);                                                           // raw non-ASCII is refused: callers must encode
  assert.equal(p('/shop/9'), '/shop/9'); assert.equal(p('/store/9'), '/store/9'); assert.equal(p('/about'), '/about'); assert.equal(p('/u/aso.karim/followers'), '/u/aso.karim/followers');
  assert.equal(p('/reels?utm=1&focus=comment&x=//evil.example'), '/reels?focus=comment');            // only focus survives
  assert.equal(p('/reels#fragment'), '/reels'); assert.equal(p('/reels?focus=nope'), '/reels');
});
test('parseRoute: open-redirect tricks all fail', () => {
  const bad = [
    '//evil.example', '/\\evil.example', '/\\\\evil.example', 'https://evil.example', 'http://evil.example/reels', 'javascript:alert(1)', 'data:text/html,x', 'evil.example', 'reels', '',
    'https://app.example.test@evil.example', '/@evil.example', '/reels/..', '/reels/../u/x', '/./reels', '/reels//x', '/reels/%2e%2e', '/reels/%2E%2E/x', '/reels%2F..%2Fx',
    '/p/%2F%2Fevil.example', '/p/a%5Cb', '/p/a%2Fb', '/p/%00', '/p/a b', '/p/a\tb', '/p/a\nb', '/reels\r\nSet-Cookie: x=1', '/reels\u202Eabc', '/u/ADMIN', '/u/ab', '/u/' + 'a'.repeat(31),
    '/p/' + 'a'.repeat(65), '/' + 'a/'.repeat(200), '/unknown', '/login', '/signup', '/%E0%A4%A', '/p/%', '/p/é', '/reels?focus=comment\u0000',
    '/ /reels', '///reels', '/\u0000', '/reels\\',
  ];
  for (const b of bad) assert.equal(parseRoute(b), null, JSON.stringify(b));
  for (const b of bad) assert.equal(sanitizeReturnTo(b), '/reels', JSON.stringify(b));
  for (const x of [null, undefined, 5, {}, [], true]) assert.equal(parseRoute(x), null);
  assert.equal(sanitizeReturnTo('/p/a'.padEnd(301, 'a')), '/reels');
});
test('parseRoute: more refusals, and the path is always rebuilt, never echoed', () => {
  for (const b of ['/u/...', '/u/a..b', '/u/.abc', '/u/abc.', '/u/abc_', '/u/_abc', '/tags/a%20b', '/tags/a-b', '/tags/e\u0301', '/reels?x=a\\b', '/reels?focus=comment&x=\\evil', '/reels/', '/reels//', '/shop/%', '/p/%2e%2e%2e'])
    assert.equal(parseRoute(b), null, JSON.stringify(b));
  assert.equal(parseRoute('/tags/%C3%A9')?.path, '/tags/%C3%A9');
  assert.equal(parseRoute('/tags/%D9%86%D9%8E')?.path, '/tags/%D9%86%D9%8E');                          // Arabic letter with a vowel mark
  assert.equal(parseRoute('/tags/' + 'a'.repeat(50))?.path, '/tags/' + 'a'.repeat(50)); assert.equal(parseRoute('/tags/' + 'a'.repeat(51)), null);                                      // NFC form is fine
  assert.equal(parseRoute('/p/%61bc')?.path, '/p/abc'); assert.equal(parseRoute('/u/a%2Eb')?.path, '/u/a.b'); assert.equal(parseRoute('/u/a_b.c')?.path, '/u/a_b.c');
  const ok = '/reels?focus=comment&' + 'x'.repeat(260); assert.equal(ok.length > 270 && ok.length <= 300, true); assert.equal(parseRoute(ok)?.path, '/reels?focus=comment');
  assert.equal(parseRoute(ok + 'x'.repeat(40)), null);                                                   // over 300 characters
});
test('parseRoute: even a route that accepts any text cannot be tricked', () => {
  const ANY = /^.*$/s;
  const routes: Route[] = [{ screen: 'post', seg: ['p', ANY], open: true }, { screen: 'post', seg: ['q', ANY, ANY], open: true }, { screen: 'post', seg: ['deep', ANY, ANY, ANY, ANY], open: true }, { screen: 'post', seg: ['five', 'a', 'b', 'c', 'd'], open: true }];
  const p = (s: string) => parseRoute(s, routes)?.path;
  assert.equal(p('/p/hello'), '/p/hello'); assert.equal(p('/q/a/b'), '/q/a/b');
  for (const b of ['/p/', '/p/..', '/p/.', '/p/%2e%2e', '/p/%2E', '/p/a%2Fb', '/p/a%5Cb', '/p/%', '/p/%E0%A4%A', '/p/a%00', '/p/e%CC%81', '/q//b', '/q/a/', '//p/x', '/five/a/b/c/d', '/deep/a/b/c/d'])
    assert.equal(p(b), undefined, b);
  assert.equal(p('/p/\u00e9'.replace('\u00e9', '%C3%A9')), '/p/%C3%A9');
});
test('parseRoute: every route in the table parses and is rebuilt exactly', () => {
  const sample = (p: string | RegExp): string => typeof p === 'string' ? p : (['id-1', 'user_1', 'tag1'].find(c => p.test(c)) ?? 'zz');
  for (const r of ROUTES) {
    const path = '/' + r.seg.map(sample).join('/');
    const got = parseRoute(path);
    assert.ok(got, path); assert.equal(got!.path, path); assert.equal(got!.screen, r.screen); assert.equal(got!.open, r.open);
  }
  assert.deepEqual([...SCREENS].sort(), ['activity', 'cart', 'chat', 'chats', 'create', 'explore', 'followers', 'home', 'info', 'me', 'notifications', 'post', 'product', 'products', 'profile', 'reel', 'reels', 'saved', 'search', 'settings', 'store', 'tag'].sort());
});

// ── screens ──
test('public screens open for guests; account screens gate and remember where to return', () => {
  for (const p of ['/reels', '/reels/r1', '/home', '/explore', '/search', '/p/p1', '/u/aso.karim', '/tags/kurdish', '/shop', '/shop/9', '/store/3', '/about', '/terms', '/privacy', '/help'])
    assert.deepEqual(accessFor(GUEST, p), { kind: 'open' }, p);
  for (const p of ['/activity', '/notifications', '/chats', '/chats/7', '/me', '/create', '/settings', '/saved', '/cart', '/u/aso.karim/followers', '/u/aso.karim/following'])
    assert.deepEqual(accessFor(GUEST, p), { kind: 'gate', returnTo: p }, p);
  for (const p of ['/activity', '/chats', '/me', '/create', '/settings', '/reels']) assert.deepEqual(accessFor(MEMBER, p), { kind: 'open' }, p);
  assert.deepEqual(accessFor(GUEST, '/nope'), { kind: 'not_found' });
  assert.deepEqual(accessFor(GUEST, '//evil.example'), { kind: 'not_found' });
});
test('landing: guests start on Reels, a link wins, members return to their last tab', () => {
  assert.equal(resolveLanding({ session: GUEST }), '/reels');
  assert.equal(resolveLanding({ session: GUEST, lastTab: 'chats' }), '/reels');
  assert.equal(resolveLanding({ session: GUEST, deepLink: '/reels/r9' }), '/reels/r9');
  assert.equal(resolveLanding({ session: GUEST, deepLink: '/p/p7' }), '/p/p7');
  assert.equal(resolveLanding({ session: GUEST, deepLink: '/chats/3' }), '/reels');                    // a link to a private screen does not skip the gate
  assert.equal(resolveLanding({ session: GUEST, deepLink: '//evil.example' }), '/reels');
  assert.equal(resolveLanding({ session: MEMBER, deepLink: '/chats/3' }), '/chats/3');
  assert.equal(resolveLanding({ session: MEMBER, lastTab: 'explore' }), '/explore');
  assert.equal(resolveLanding({ session: MEMBER, lastTab: 'nope' }), '/home');
  assert.equal(resolveLanding({ session: MEMBER }), '/home');
  assert.equal(resolveLanding({ session: MEMBER, deepLink: 'https://evil.example', lastTab: 'me' }), '/me');
});

// ── intent ──
test('buildIntent keeps only what is needed and cleans returnTo', () => {
  const i = val(buildIntent('like', { kind: 'reel', id: 'r1' }, '/reels/r1?utm=x#y', NOW));
  assert.deepEqual(i, { v: 1, action: 'like', target: { kind: 'reel', id: 'r1' }, returnTo: '/reels/r1', createdAt: NOW });
  assert.equal(val(buildIntent('like', { kind: 'reel', id: 'r1' }, 'https://evil.example', NOW)).returnTo, '/reels');
  assert.equal(val(buildIntent('create', null, '/create', NOW)).target, null);
  assert.equal(code(buildIntent('delete_account', null, '/', NOW)), 'unknown_action');
  assert.equal(val(buildIntent('like', { kind: 'post', id: 'p' }, '/', NOW)).target?.kind, 'post');
  assert.equal(code(buildIntent('like', { kind: 'profile', id: 'u' }, '/', NOW)), 'bad_target');
  assert.equal(code(buildIntent('like', { kind: 'reel', id: 'r1' }, '/', -1)), 'bad_time');
  assert.equal(code(buildIntent('like', { kind: 'reel', id: 'r1' }, '/', 1.5)), 'bad_time');
  const t = { kind: 'reel' as const, id: 'r1', extra: 'x' } as Target; assert.deepEqual(val(buildIntent('like', t, '/', NOW)).target, { kind: 'reel', id: 'r1' });
});
test('parseIntent: a good intent round-trips and every bad one is refused', () => {
  const good = val(buildIntent('follow', { kind: 'profile', id: 'u1' }, '/u/aso.karim', NOW));
  assert.deepEqual(val(parseIntent(JSON.parse(JSON.stringify(good)), NOW + 1000)), good);
  const c = (patch: Record<string, unknown>, now = NOW + 1000): string => code(parseIntent({ ...good, ...patch }, now));
  assert.equal(c({ v: 2 }), 'version'); assert.equal(c({ action: 'delete_account' }), 'unknown_action'); assert.equal(c({ action: 'toString' }), 'unknown_action'); assert.equal(c({ action: 5 }), 'unknown_action');
  assert.equal(c({ target: { kind: 'reel', id: 'r1' } }), 'bad_target'); assert.equal(c({ target: { kind: 'profile' } }), 'bad_target'); assert.equal(c({ target: 'x' }), 'bad_target'); assert.equal(c({ target: [] }), 'bad_target'); assert.equal(c({ target: null }), 'bad_target');
  assert.equal(c({ target: { kind: 'profile', id: '../../x' } }), 'bad_target');
  assert.equal(c({ createdAt: '1' }), 'bad_time'); assert.equal(c({ createdAt: 1.5 }), 'bad_time'); assert.equal(c({ createdAt: NaN }), 'bad_time');
  assert.equal(c({ createdAt: NOW + 61_000 }, NOW), 'from_the_future'); assert.equal(parseIntent({ ...good, createdAt: NOW + 60_000 }, NOW).ok, true);
  assert.equal(INTENT_TTL_MS, 1_800_000); assert.equal(c({}, NOW + 1_800_001), 'expired'); assert.equal(parseIntent(good, NOW + 1_800_000).ok, true);
  assert.equal(c({ returnTo: 'https://evil.example' }), 'bad_return'); assert.equal(c({ returnTo: '//evil.example' }), 'bad_return'); assert.equal(c({ returnTo: '/u/aso.karim?utm=1' }), 'bad_return'); assert.equal(c({ returnTo: 5 }), 'bad_return');
  for (const raw of [null, undefined, 'x', 5, [], true]) assert.equal(code(parseIntent(raw, NOW)), 'shape');
  const withExtra = val(parseIntent({ ...good, token: 'secret', admin: true }, NOW)); assert.deepEqual(Object.keys(withExtra).sort(), ['action', 'createdAt', 'returnTo', 'target', 'v']);
  assert.equal(val(parseIntent({ ...val(buildIntent('create', null, '/create', NOW)), target: undefined }, NOW)).target, null);
});
test('focus table: only actions that reopen a screen have a focus, and every one of them has one except create', () => {
  for (const a of Object.keys(FOCUS_OF)) assert.equal(GATED_ACTIONS[a as keyof typeof GATED_ACTIONS].replay, 'reopen', a);
  for (const [a, r] of Object.entries(GATED_ACTIONS)) if (r.replay === 'reopen' && a !== 'create') assert.ok(a in FOCUS_OF, a);
  assert.equal('create' in FOCUS_OF, false);
});
test('planReplay: perform only the four safe actions; reopen the rest; never navigate off-site', () => {
  const plan = (a: string, t: Target | null, rt: string) => planReplay(val(buildIntent(a, t, rt, NOW)));
  assert.deepEqual(plan('like', { kind: 'reel', id: 'r1' }, '/reels/r1'), { perform: { action: 'like', target: { kind: 'reel', id: 'r1' } }, navigate: '/reels/r1' });
  assert.equal(plan('follow', { kind: 'profile', id: 'u1' }, '/u/aso.karim').perform?.action, 'follow');
  assert.equal(plan('save', { kind: 'product', id: 'x1' }, '/shop/x1').perform?.action, 'save');
  assert.equal(plan('comment_like', { kind: 'comment', id: 'c1' }, '/p/p1').perform?.action, 'comment_like');
  assert.deepEqual(plan('comment', { kind: 'post', id: 'p1' }, '/p/p1'), { perform: null, navigate: '/p/p1?focus=comment' });
  assert.deepEqual(plan('message', { kind: 'profile', id: 'u1' }, '/u/aso.karim'), { perform: null, navigate: '/u/aso.karim?focus=message' });
  assert.deepEqual(plan('add_to_cart', { kind: 'product', id: 'x1' }, '/shop/x1'), { perform: null, navigate: '/shop/x1?focus=cart' });
  assert.deepEqual(plan('buy', { kind: 'product', id: 'x1' }, '/shop/x1'), { perform: null, navigate: '/shop/x1?focus=buy' });
  assert.deepEqual(plan('block', { kind: 'profile', id: 'u1' }, '/u/aso.karim'), { perform: null, navigate: '/u/aso.karim' });
  assert.deepEqual(plan('create', null, '/create'), { perform: null, navigate: '/create' });
  assert.equal(plan('like', { kind: 'reel', id: 'r1' }, '/reels/r1?focus=comment').navigate, '/reels/r1?focus=comment');
  assert.equal(plan('comment', { kind: 'reel', id: 'r1' }, '/reels/r1?focus=comment').navigate, '/reels/r1?focus=comment');            // never ?focus=comment?focus=comment
  assert.equal(plan('reply', { kind: 'comment', id: 'c1' }, '/p/p1?focus=comment').navigate, '/p/p1?focus=reply');
  for (const a of Object.keys(GATED_ACTIONS)) {
    const rule = GATED_ACTIONS[a as keyof typeof GATED_ACTIONS]; const kind = rule.kinds[0];
    const p = plan(a, kind ? { kind, id: 'i1' } : null, '/reels/i1');
    assert.match(p.navigate, /^\/[a-z]/); const f = p.navigate.split('?focus=')[1]; if (f) assert.ok((FOCUS as readonly string[]).includes(f));
  }
});

// ── nudge ──
test('countsAsView needs a real look, not a scroll past', () => {
  assert.equal(REEL_VIEW_MIN_MS, 1500); assert.equal(countsAsView(1499), false); assert.equal(countsAsView(1500), true);
  assert.equal(countsAsView(REEL_VIEW_MIN_MS), true); assert.equal(countsAsView(REEL_VIEW_MIN_MS - 1), false); assert.equal(countsAsView(NaN), false); assert.equal(countsAsView(Infinity), false); assert.equal(countsAsView(-5), false);
});
const run = (n: number, start: NudgeState = NUDGE_START, today = '2026-12-29', t0 = NOW, step = 20_000, cfg = NUDGE) => {
  let s = start; const shown: Array<[number, string]> = []; let t = t0;
  for (let i = 1; i <= n; i++) { const r = onReelViewed(s, today, t, cfg); s = r.state; if (r.show !== 'none') shown.push([i, r.show]); t += step; }
  return { s, shown };
};
test('nudge: first soft prompt after 8 reels, then every 10, never a wall by default', () => {
  assert.deepEqual(run(7).shown, []); assert.deepEqual(run(8).shown, [[8, 'soft']]);
  assert.deepEqual(run(40).shown, [[8, 'soft'], [18, 'soft'], [28, 'soft'], [38, 'soft']]);
  assert.equal(run(500).shown.some(([, k]) => k === 'hard'), false);
});
test('nudge: dismissing three times slows it to every 20; the cooldown holds it back', () => {
  let s = run(8).s; assert.equal(s.lastNudgeAt !== null, true);
  const later = NOW + 1_000_000;                                                                      // far past the cooldown, so only the counters decide
  s = onNudgeDismissed(onNudgeDismissed(s)); assert.equal(s.dismissals, 2); assert.deepEqual(run(10, s, '2026-12-29', later).shown, [[10, 'soft']]);
  s = onNudgeDismissed(s); assert.equal(s.dismissals, 3);
  assert.deepEqual(run(19, s, '2026-12-29', later).shown, []); assert.deepEqual(run(20, s, '2026-12-29', later).shown, [[20, 'soft']]);
  // 10 reels in one second right after a prompt: the cooldown wins over the counter
  const fast = run(10, { ...NUDGE_START, lastNudgeAt: NOW, sinceNudge: 0, day: '2026-12-29' }, '2026-12-29', NOW + 1, 1);
  assert.deepEqual(fast.shown, []); assert.equal(fast.s.sinceNudge, 10);
  assert.deepEqual(onReelViewed(fast.s, '2026-12-29', NOW + 180_000 + 1).show, 'soft');
  assert.deepEqual(onReelViewed({ ...fast.s, lastNudgeAt: NOW }, '2026-12-29', NOW + 180_000).show, 'soft');
  assert.deepEqual(onReelViewed({ ...fast.s, lastNudgeAt: NOW }, '2026-12-29', NOW + 179_999).show, 'none');
});
test('nudge: the optional hard wall counts per day and resets on a new day', () => {
  const cfg = { ...NUDGE, hardWallPerDay: 50 };
  const a = run(60, NUDGE_START, '2026-12-29', NOW, 20_000, cfg);
  assert.deepEqual(a.shown.filter(([, k]) => k === 'hard').map(([i]) => i), [51, 52, 53, 54, 55, 56, 57, 58, 59, 60]);
  assert.equal(a.s.viewedToday, 60);
  const next = onReelViewed(a.s, '2026-12-30', NOW + 86_400_000, cfg); assert.equal(next.show, 'none'); assert.equal(next.state.viewedToday, 1); assert.equal(next.state.sinceNudge, 1); assert.equal(next.state.day, '2026-12-30');
  assert.equal(onReelViewed({ ...NUDGE_START, day: '2026-12-29', viewedToday: 49 }, '2026-12-29', NOW, cfg).show, 'none');
  assert.equal(onReelViewed({ ...NUDGE_START, day: '2026-12-29', viewedToday: 50 }, '2026-12-29', NOW, cfg).show, 'hard');
});

// ── guest id ──
test('guest id: 16 random bytes, 22 URL-safe characters, and nothing else is accepted', () => {
  const id = val(generateGuestId(Uint8Array.from({ length: 16 }, (_, i) => i * 17)));
  assert.equal(id.length, 22); assert.equal(isValidGuestId(id), true); assert.equal(val(generateGuestId(new Uint8Array(16))), 'AAAAAAAAAAAAAAAAAAAAAA'); assert.equal(val(generateGuestId(new Uint8Array(16).fill(255))), '_____________________w');
  assert.equal(code(generateGuestId(new Uint8Array(15))), 'need_16_bytes'); assert.equal(code(generateGuestId(new Uint8Array(17))), 'need_16_bytes');
  for (const bad of ['', 'a'.repeat(21), 'a'.repeat(23), 'a'.repeat(21) + '=', 'a'.repeat(21) + '+', 'a'.repeat(21) + '/', 'a'.repeat(21) + ' ', 'a'.repeat(21) + '\n', null, undefined, 5, {}]) assert.equal(isValidGuestId(bad), false, JSON.stringify(bad));
});

// ── watch signals ──
test('topicsFromWatch: only real watching counts, two views minimum, stable order', () => {
  const ev = (tags: string[], w: number, d = 10_000) => ({ tags, watchedMs: w, durationMs: d });
  assert.deepEqual(topicsFromWatch([ev(['Food'], 9000), ev(['food'], 10_000), ev(['music'], 10_000), ev(['music'], 4000)]), ['food']);       // music: second view under 50%
  assert.deepEqual(topicsFromWatch([ev(['a'], 10_000), ev(['a'], 10_000), ev(['b'], 20_000), ev(['b'], 20_000)]), ['b', 'a']);                // rewatch scores up to 2
  assert.deepEqual(topicsFromWatch([ev(['b'], 20_000), ev(['b'], 20_000), ev(['c'], 50_000), ev(['c'], 50_000)]), ['b', 'c']);                // ...and no more than 2 (tie, then alphabetical)
  assert.deepEqual(topicsFromWatch([ev(['b'], 10_000), ev(['a'], 10_000), ev(['a'], 10_000), ev(['b'], 10_000)]), ['a', 'b']);                // tie: alphabetical
  assert.deepEqual(topicsFromWatch([ev(['a', 'a', 'A'], 10_000), ev(['a'], 10_000)]), ['a']);                                                // duplicates in one event count once
  assert.deepEqual(topicsFromWatch([ev(['a'], 5000), ev(['a'], 5000)]), ['a']); assert.deepEqual(topicsFromWatch([ev(['a'], 4999), ev(['a'], 4999)]), []);
  assert.deepEqual(topicsFromWatch([ev(['a'], 10_000, 0), ev(['a'], 10_000, 0), ev(['a'], 10_000, -1), ev(['a'], NaN, 1000), ev(['a'], 1000, NaN), ev(['a'], -1, 1000), ev(['a'], Infinity, 1000), ev(['a'], 1000, Infinity)]), []);
  assert.deepEqual(topicsFromWatch([ev(['a b'], 10_000), ev(['a b'], 10_000), ev(['<x>'], 10_000), ev(['<x>'], 10_000), ev([''], 10_000), ev([''], 10_000), ev(['x'.repeat(51)], 10_000), ev(['x'.repeat(51)], 10_000)]), []);
  assert.deepEqual(topicsFromWatch([ev(['نبراس'], 10_000), ev([' نبراس '], 10_000)]), ['نبراس']);
  assert.deepEqual(topicsFromWatch([ev(['e\u0301'], 10_000), ev(['\u00e9'], 10_000)]), ['\u00e9']);
  assert.deepEqual(topicsFromWatch([ev(['نَبراس'], 10_000), ev(['نَبراس'], 10_000)]), ['نَبراس']);                                  // a vowel mark is part of the word                                         // decomposed and composed spellings are the same topic
  const many = Array.from({ length: 12 }, (_, i) => `t${String(i).padStart(2, '0')}`); const twice = [...many, ...many].map(t => ev([t], 10_000));
  assert.equal(topicsFromWatch(twice).length, 8); assert.deepEqual(topicsFromWatch(twice), many.slice(0, 8));
  assert.deepEqual(topicsFromWatch([ev(['t1', 't2', 't3', 't4', 't5', 't6'], 10_000), ev(['t1', 't2', 't3', 't4', 't5', 't6'], 10_000)]), ['t1', 't2', 't3', 't4', 't5']);   // 5 tags per event
  const old = Array.from({ length: 199 }, () => ev(['zzz'], 10_000)); assert.deepEqual(topicsFromWatch([ev(['old'], 10_000), ev(['old'], 10_000), ...old]), ['zzz']);      // only the last 200 events
  assert.deepEqual(topicsFromWatch([]), []);
});

// ── visibility ──
const OWNER: OwnerRow = { suspended: false, deleted: false, isPrivate: false, guestVisible: true, ageGroup: 'adult', flagged: false, searchIndexable: true };
const ITEM: ItemRow = { kind: 'reel', status: 'published', moderation: 'clean', audience: 'everyone', ageRestricted: false, publishedAt: NOW - 1000, expiresAt: null, deleted: false, noindex: false };
test('visibility: the good case is visible and indexable', () => {
  assert.equal(ownerGuestVisible(OWNER), true); assert.equal(itemGuestVisible(ITEM, OWNER, NOW), true); assert.equal(itemIndexable(ITEM, OWNER, NOW), true);
});
test('visibility: every single deviation hides the item from guests (fail closed)', () => {
  const o = (p: Partial<OwnerRow>): OwnerRow => ({ ...OWNER, ...p }); const i = (p: Partial<ItemRow>): ItemRow => ({ ...ITEM, ...p });
  for (const p of [{ suspended: true }, { deleted: true }, { isPrivate: true }, { guestVisible: false }, { ageGroup: 'minor' as const }, { flagged: true }]) {
    assert.equal(ownerGuestVisible(o(p)), false, JSON.stringify(p)); assert.equal(itemGuestVisible(ITEM, o(p), NOW), false, JSON.stringify(p));
  }
  for (const p of [{ status: 'pending' as const }, { status: 'rejected' as const }, { status: 'removed' as const }, { status: 'draft' as const }, { status: 'active' as const }, { moderation: 'nsfw' as const }, { moderation: 'unknown' as const },
    { audience: 'followers' as const }, { audience: 'private' as const }, { ageRestricted: true }, { publishedAt: null }, { publishedAt: NOW + 1 }, { expiresAt: NOW }, { expiresAt: NOW - 1 }, { deleted: true }])
    assert.equal(itemGuestVisible(i(p), OWNER, NOW), false, JSON.stringify(p));
  assert.equal(itemGuestVisible(i({ publishedAt: NOW }), OWNER, NOW), true); assert.equal(itemGuestVisible(i({ expiresAt: NOW + 1 }), OWNER, NOW), true);
  assert.equal(itemGuestVisible(i({ kind: 'product', status: 'active' }), OWNER, NOW), true); assert.equal(itemGuestVisible(i({ kind: 'product', status: 'sold_out' }), OWNER, NOW), true);
  assert.equal(itemGuestVisible(i({ kind: 'product', status: 'published' }), OWNER, NOW), false); assert.equal(itemGuestVisible(i({ kind: 'product', status: 'draft' }), OWNER, NOW), false);
  assert.equal(itemGuestVisible(i({ kind: 'post', status: 'sold_out' }), OWNER, NOW), false);
  assert.equal(itemGuestVisible(ITEM, { ...OWNER, ageGroup: 'minor' }, NOW, { minorsVisibleToGuests: true }), true);
  assert.equal(itemIndexable(ITEM, { ...OWNER, ageGroup: 'minor' }, NOW, { minorsVisibleToGuests: true }), false);                       // visible is not the same as indexable
});
test('visibility: indexing is narrower than viewing', () => {
  assert.equal(itemIndexable(ITEM, { ...OWNER, searchIndexable: false }, NOW), false); assert.equal(itemIndexable({ ...ITEM, noindex: true }, OWNER, NOW), false);
  assert.equal(itemGuestVisible(ITEM, { ...OWNER, searchIndexable: false }, NOW), true); assert.equal(itemGuestVisible({ ...ITEM, noindex: true }, OWNER, NOW), true);
  assert.equal(itemIndexable(ITEM, { ...OWNER, isPrivate: true }, NOW), false); assert.equal(itemIndexable({ ...ITEM, moderation: 'nsfw' }, OWNER, NOW), false);
});

// ── public profile ──
const ROW = { id: 'u1', username: 'aso.karim', displayName: 'Aso  Karim', avatarUrl: 'https://cdn.example.test/a.jpg', bio: 'Hello\nworld', verified: true, followersCount: 10, followingCount: 5, postsCount: 3,
  suspended: false, deleted: false, isPrivate: false, guestVisible: true, ageGroup: 'adult', flagged: false, searchIndexable: true };
test('toPublicProfile returns exactly the allow-list and nothing else', () => {
  const canary = { phone: '+9647501234567', phoneHmac: 'deadbeef', email: 'a@b.test', birthDate: '2001-02-03', discoverableByPhone: 'everyone', lastSeen: '2026-12-29T11:00:00Z', location: '36.19,44.01', passwordHash: 'x', deviceTokens: ['t'], blocks: ['u9'], notes: 'admin note', role: 'admin', ipAddress: '10.0.0.1' };
  const p = val(toPublicProfile({ ...ROW, ...canary }));
  assert.deepEqual(Object.keys(p).sort(), [...PUBLIC_PROFILE_KEYS].sort());
  const json = JSON.stringify(p); for (const v of ['9647501234567', 'deadbeef', 'a@b.test', '2001-02-03', '36.19', 'admin', '10.0.0.1', 'discoverable', 'ageGroup', 'adult', 'suspended']) assert.equal(json.includes(v), false, v);
  assert.deepEqual(p, { id: 'u1', username: 'aso.karim', displayName: 'Aso Karim', avatarUrl: 'https://cdn.example.test/a.jpg', bio: 'Hello world', verified: true, followersCount: 10, followingCount: 5, postsCount: 3 });
});
test('toPublicProfile: anything not clearly public is refused, and bad values are cleaned', () => {
  for (const p of [{ suspended: true }, { deleted: true }, { isPrivate: true }, { guestVisible: false }, { ageGroup: 'minor' }, { flagged: true }, { suspended: undefined }, { isPrivate: undefined }, { guestVisible: 'true' }, { ageGroup: undefined }, { deleted: null }])
    assert.equal(code(toPublicProfile({ ...ROW, ...p })), 'not_public', JSON.stringify(p));
  assert.equal(code(toPublicProfile({})), 'not_public');
  assert.equal(code(toPublicProfile({ ...ROW, id: '../x' })), 'bad_id'); assert.equal(code(toPublicProfile({ ...ROW, id: 5 })), 'bad_id'); assert.equal(code(toPublicProfile({ ...ROW, username: 'ADMIN' })), 'bad_username'); assert.equal(code(toPublicProfile({ ...ROW, username: undefined })), 'bad_username');
  assert.equal(val(toPublicProfile({ ...ROW, avatarUrl: 'http://x.test/a.jpg' })).avatarUrl, null); assert.equal(val(toPublicProfile({ ...ROW, avatarUrl: 'javascript:alert(1)' })).avatarUrl, null); assert.equal(val(toPublicProfile({ ...ROW, avatarUrl: 'https://x.test/a b' })).avatarUrl, null);
  assert.equal(val(toPublicProfile({ ...ROW, avatarUrl: 'https://x.test/' + 'a'.repeat(500) })).avatarUrl, null); assert.equal(val(toPublicProfile({ ...ROW, avatarUrl: null })).avatarUrl, null);
  assert.equal(val(toPublicProfile({ ...ROW, displayName: undefined })).displayName, 'aso.karim'); assert.equal(val(toPublicProfile({ ...ROW, displayName: 'x'.repeat(100) })).displayName.length, 80);
  assert.equal(val(toPublicProfile({ ...ROW, bio: 'x'.repeat(400) })).bio.length, 300); assert.equal(val(toPublicProfile({ ...ROW, bio: 'a\u202Eb\u0000c' })).bio, 'a b c'); assert.equal(val(toPublicProfile({ ...ROW, bio: 5 })).bio, '');
  assert.equal(val(toPublicProfile({ ...ROW, verified: 'true' })).verified, false); assert.equal(val(toPublicProfile({ ...ROW, followersCount: -1, followingCount: 1.5, postsCount: '3' })).followersCount, 0);
  const c = val(toPublicProfile({ ...ROW, followersCount: -1, followingCount: 1.5, postsCount: '3' })); assert.deepEqual([c.followersCount, c.followingCount, c.postsCount], [0, 0, 0]);
  assert.equal(val(toPublicProfile({ ...ROW, ageGroup: 'minor' }, { minorsVisibleToGuests: true })).id, 'u1');
});

// ── budgets ──
test('guest budgets are the agreed numbers', () => {
  assert.deepEqual(GUEST_BUDGETS, {
    page: { perIp: 120, perDevice: 60, perIpNoDevice: 40, windowMs: 60_000 }, detail: { perIp: 240, perDevice: 120, perIpNoDevice: 80, windowMs: 60_000 },
    search: { perIp: 40, perDevice: 20, perIpNoDevice: 12, windowMs: 60_000 }, comments: { perIp: 120, perDevice: 60, perIpNoDevice: 40, windowMs: 60_000 } });
});
test('slidingWindow: counts inside the window, refused requests are not recorded, waiting works', () => {
  let st: readonly number[] = []; const out: boolean[] = [];
  for (let i = 0; i < 6; i++) { const r = slidingWindow(st, NOW + i, 5, 1000); st = r.stamps; out.push(r.allowed); }
  assert.deepEqual(out, [true, true, true, true, true, false]); assert.equal(st.length, 5);
  const blocked = slidingWindow(st, NOW + 10, 5, 1000); assert.equal(blocked.allowed, false); assert.equal(blocked.retryAfterMs, 990); assert.equal(blocked.remaining, 0);
  assert.equal(slidingWindow(st, NOW + 1000, 5, 1000).allowed, true);                                  // the oldest stamp (NOW) has just left the window
  assert.equal(slidingWindow(st, NOW + 999, 5, 1000).allowed, false);
  assert.equal(slidingWindow([NOW + 5], NOW, 5, 1000).stamps.length, 1);                              // a stamp from the future is ignored
  assert.equal(slidingWindow([], NOW, 5, 1000).remaining, 4);
  assert.equal(slidingWindow([NOW - 1000], NOW, 1, 1000).allowed, true); assert.equal(slidingWindow([NOW - 999], NOW, 1, 1000).allowed, false);
});
test('decideGuestBudget: the IP limit always applies, a missing guest id is stricter, rotating ids does not help', () => {
  const b = GUEST_BUDGETS.page;
  let ip: readonly number[] = []; let dev: readonly number[] | null = []; let allowed = 0;
  for (let i = 0; i < 100; i++) { const r = decideGuestBudget('page', ip, dev, NOW + i); ip = r.ipStamps; dev = r.deviceStamps; if (r.allowed) allowed++; }
  assert.equal(allowed, b.perDevice);
  ip = []; let n = 0; for (let i = 0; i < 300; i++) { const r = decideGuestBudget('page', ip, null, NOW + i); ip = r.ipStamps; if (r.allowed) n++; }
  assert.equal(n, b.perIpNoDevice);
  ip = []; n = 0; for (let i = 0; i < 400; i++) { const r = decideGuestBudget('page', ip, [], NOW + i); ip = r.ipStamps; if (r.allowed) n++; }       // a fresh device id every time
  assert.equal(n, b.perIp);
  const r = decideGuestBudget('search', Array.from({ length: GUEST_BUDGETS.search.perIp }, (_, i) => NOW + i), [], NOW + 100);
  assert.equal(r.allowed, false); assert.equal(r.retryAfterMs, NOW + GUEST_BUDGETS.search.windowMs - (NOW + 100));
  const both = decideGuestBudget('search', Array.from({ length: 40 }, () => NOW), Array.from({ length: 20 }, () => NOW + 30_000), NOW + 31_000);
  assert.equal(both.retryAfterMs, 59_000);                                                   // the longer wait of the two
  for (const k of ['page', 'detail', 'search', 'comments'] as const) { const x = GUEST_BUDGETS[k]; assert.ok(x.perIpNoDevice < x.perIp && x.perDevice < x.perIp && x.windowMs > 0, k); }
});
test('a refused guest request does not grow the stored counters', () => {
  const full = Array.from({ length: 60 }, (_, i) => NOW + i);
  const r = decideGuestBudget('page', full, full, NOW + 100); assert.equal(r.allowed, false); assert.equal(r.deviceStamps!.length, 60); assert.equal(r.ipStamps.length, 60);
});

// ── caching ──
test('cachePolicy: guests are cacheable at the edge, credentialed requests never are', () => {
  const all = ['reels_page', 'reel', 'post', 'profile', 'profile_posts', 'products', 'product', 'tag', 'comments', 'search', 'sitemap'] as const;
  for (const e of all) {
    const g = cachePolicy(e, false); assert.match(g.cacheControl, /^public, .*s-maxage=\d+/); assert.doesNotMatch(g.cacheControl, /private|no-store/); assert.equal(g.setCookieAllowed, false); assert.doesNotMatch(g.vary, /Cookie|Authorization/);
    const m = cachePolicy(e, true); assert.equal(m.cacheControl, 'private, no-store'); assert.match(m.vary, /Authorization/); assert.match(m.vary, /Cookie/);
  }
});
test('stripViewerFields removes viewer-only fields at any depth and keeps the rest', () => {
  const body = { id: 'p1', likedByMe: true, owner: { id: 'u1', followedByMe: true, followsMe: false, name: 'x' }, comments: [{ id: 'c1', canComment: true, text: 'hi', replies: [{ id: 'c2', myVote: 1 }] }], n: 3, nil: null };
  assert.deepEqual(stripViewerFields(body), { id: 'p1', owner: { id: 'u1', name: 'x' }, comments: [{ id: 'c1', text: 'hi', replies: [{ id: 'c2' }] }], n: 3, nil: null });
  assert.deepEqual([...VIEWER_FIELDS].sort(), ['blockedByMe', 'canComment', 'canMessage', 'followedByMe', 'followsMe', 'likedByMe', 'myVote', 'savedByMe']);
  for (const f of VIEWER_FIELDS) assert.equal(JSON.stringify(stripViewerFields({ a: { [f]: 1 } })).includes(f), false, f);
  assert.equal(stripViewerFields(5), 5); assert.equal(stripViewerFields(null), null); assert.deepEqual(stripViewerFields([]), []);
  assert.deepEqual(body.owner, { id: 'u1', followedByMe: true, followsMe: false, name: 'x' });             // the input is not changed
});
