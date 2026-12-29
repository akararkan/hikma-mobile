import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  prepareUpload, chunk, maskPhone, looksLikeEnumeration, uploadBudget, matchRefusal, defaultDiscoverability, buildStarterFollowList, contactsAction,
  UPLOAD, BUDGET, type MatchCandidate, type NumberParser, type ContactsPlanInput,
} from './contacts.js';
import { hmacNumber } from './hmac.js';

// A tiny parser for tests: Iraqi style. Real parsing uses libphonenumber (see contacts.libphone.test.ts).
const parse: NumberParser = (raw, region) => {
  const d = raw.replace(/[^\d+]/gu, '');
  let e: string;
  if (d.startsWith('+')) e = d; else if (d.startsWith('00')) e = '+' + d.slice(2); else if (d.startsWith('0') && region === 'IQ') e = '+964' + d.slice(1); else return null;
  if (!/^\+\d{8,15}$/u.test(e)) return null;
  return { e164: e, mobile: !e.startsWith('+9641') };           // +9641... = Baghdad landline in this fake
};
const base = { region: 'IQ', parse };

// ── prepareUpload ──
test('prepareUpload: unique, sorted, E.164 only, and nothing but numbers is sent', () => {
  const p = prepareUpload([{ numbers: ['0750 111 2222'] }, { numbers: ['+964 770 333 4444', '0750 111 2222'] }, { numbers: ['009647901112222'] }], base);
  assert.deepEqual(p.numbers, ['+9647501112222', '+9647703334444', '+9647901112222']);
  assert.deepEqual(p.entries.map(e => [e.e164, e.contactIndexes]), [['+9647501112222', [0, 1]], ['+9647703334444', [1]], ['+9647901112222', [2]]]);
  assert.deepEqual(Object.keys(p).sort(), ['batches', 'entries', 'numbers', 'stats']);
  assert.ok(p.numbers.every(n => typeof n === 'string' && /^\+\d+$/u.test(n)));
  assert.equal(p.stats.duplicate, 1); assert.equal(p.stats.unique, 3);
});
test('prepareUpload: drops junk, landlines, own number, and counts why', () => {
  const p = prepareUpload([{ numbers: ['abc'] }, { numbers: ['0120000000'] }, { numbers: ['07501112222'] }, { numbers: ['07709998888'] }, { numbers: [] }, { numbers: ['123'] }], { ...base, ownE164: '+9647501112222' });
  assert.deepEqual(p.numbers, ['+9647709998888']);
  assert.deepEqual({ ...p.stats }, { contacts: 6, considered: 6, overCap: 0, numbersSeen: 5, numbersOverLimit: 0, invalid: 2, landline: 1, own: 1, duplicate: 0, unique: 1 });
});
test('prepareUpload: the same number twice in one contact does not repeat the contact index', () => {
  const p = prepareUpload([{ numbers: ['07501112222', '+9647501112222'] }], base);
  assert.deepEqual(p.entries, [{ e164: '+9647501112222', contactIndexes: [0] }]); assert.equal(p.stats.duplicate, 1);
});
test('prepareUpload: caps contacts and numbers per contact', () => {
  const many = Array.from({ length: 5003 }, (_, i) => ({ numbers: [`0750${String(1000000 + i)}`] }));
  const p = prepareUpload(many, base);
  assert.equal(p.stats.considered, UPLOAD.maxContacts); assert.equal(p.stats.overCap, 3); assert.equal(p.numbers.length, 5000);
  assert.deepEqual(p.batches.map(b => b.length), Array(10).fill(500));
  const q = prepareUpload([{ numbers: ['07501110001', '07501110002', '07501110003', '07501110004', '07501110005'] }], base);
  assert.equal(q.numbers.length, 3); assert.equal(q.stats.numbersOverLimit, 2); assert.equal(q.stats.numbersSeen, 3);
  const r = prepareUpload(many.slice(0, 10), { ...base, maxContacts: 4, maxNumbersPerContact: 1, batchSize: 3 });
  assert.equal(r.numbers.length, 4); assert.deepEqual(r.batches.map(b => b.length), [3, 1]);
});
test('prepareUpload: empty address book; contact index points at the right contact', () => {
  const e = prepareUpload([], base); assert.deepEqual(e.numbers, []); assert.deepEqual(e.batches, []); assert.equal(e.stats.unique, 0);
  const p = prepareUpload([{ numbers: [] }, { numbers: ['07709998888'] }, { numbers: ['07501112222'] }], base);
  assert.deepEqual(p.entries.map(x => [x.e164, x.contactIndexes]), [['+9647501112222', [2]], ['+9647709998888', [1]]]);
});
test('chunk', () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]); assert.deepEqual(chunk([], 3), []); assert.deepEqual(chunk([1, 2], 0), [[1], [2]]); assert.deepEqual(chunk([1, 2, 3], 3), [[1, 2, 3]]);
});

// ── protecting numbers ──
test('hmacNumber: same as an independent implementation (Python hmac), pepper and number both matter', () => {
  assert.equal(hmacNumber('+9647501234567', 'test-pepper-v1').toString('hex'), '274dcf4c841c7f6c1ae3565f02e0ec6aa075b0df875efcb0814f343a00838d47');
  assert.equal(hmacNumber('+9647501234567', 'test-pepper-v2').toString('hex'), '4b4e6238adfab4062f0a8c99c839a34a23f047d92a5ca9e72e3bc0acab3621d2');
  assert.equal(hmacNumber('+9647501234568', Buffer.from('test-pepper-v1')).toString('hex'), 'f7879da273222ceeed0291d52d390c9cdee0b2fb4d9adcab8eeaf71fb486f363');
  assert.equal(hmacNumber('+9647501234567', 'test-pepper-v1').length, 32);
});
test('maskPhone', () => {
  assert.equal(maskPhone('+9647501234567'), '+•••••••••4567'); assert.equal(maskPhone('+9647501234567').length, 14);
  assert.equal(maskPhone('+1234567'), '••••'); assert.equal(maskPhone(''), '••••'); assert.ok(!maskPhone('+9647501234567').includes('750'));
  assert.equal(maskPhone('+12345678'), '+••••5678');
});

// ── stopping harvesting ──
const seq = (start: bigint, n: number, step = 1n): string[] => Array.from({ length: n }, (_, i) => '+' + String(start + BigInt(i) * step));
test('looksLikeEnumeration: counting up is caught, a real address book is not', () => {
  assert.equal(looksLikeEnumeration(seq(9647501000000n, 200)), true);
  assert.equal(looksLikeEnumeration(seq(9647501000000n, 200, 2n)), true);                  // every second number
  assert.equal(looksLikeEnumeration(seq(9647501000000n, 200, 3n)), false);
  let x = 123456789; const rnd = (): number => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
  const real = Array.from({ length: 800 }, () => '+9647' + String(Math.floor(rnd() * 1e9)).padStart(9, '0'));
  assert.equal(looksLikeEnumeration(real), false);
  const mixed = [...real.slice(0, 120), ...seq(9647701000000n, 40)];                         // a few family numbers in a row is fine
  assert.equal(looksLikeEnumeration(mixed), false);
  assert.equal(looksLikeEnumeration(seq(9647501000000n, 49)), false); assert.equal(looksLikeEnumeration(seq(9647501000000n, 50)), true);
  assert.equal(looksLikeEnumeration([]), false); assert.equal(looksLikeEnumeration(seq(1n, 100)), false);          // too short to be phone numbers
  assert.equal(looksLikeEnumeration(seq(9647501000000n, 100, 1n).reverse()), true);          // order of upload does not matter
  const half = [...seq(9647501000000n, 50), ...real.slice(0, 50)];
  assert.equal(looksLikeEnumeration(half), false); assert.equal(looksLikeEnumeration([...seq(9647501000000n, 60), ...real.slice(0, 40)]), true);
});
test('uploadBudget: new accounts get less, daily cap, request cap, flagged gets nothing', () => {
  const b = (o: Partial<Parameters<typeof uploadBudget>[0]>): ReturnType<typeof uploadBudget> => uploadBudget({ accountAgeHours: 100, uploadedLast24h: 0, requested: 500, flaggedEnumeration: false, ...o });
  assert.deepEqual(b({}), { allowed: 500, why: 'ok' });
  assert.deepEqual(b({ requested: 900 }), { allowed: 500, why: 'request_cap' });
  assert.deepEqual(b({ uploadedLast24h: 4800, requested: 500 }), { allowed: 200, why: 'daily_cap' });
  assert.deepEqual(b({ uploadedLast24h: 5000, requested: 10 }), { allowed: 0, why: 'daily_cap' });
  assert.deepEqual(b({ uploadedLast24h: 9999, requested: 10 }), { allowed: 0, why: 'daily_cap' });
  assert.deepEqual(b({ accountAgeHours: 23.9, uploadedLast24h: 900, requested: 500 }), { allowed: 100, why: 'daily_cap' });
  assert.deepEqual(b({ accountAgeHours: 24, uploadedLast24h: 900, requested: 500 }), { allowed: 500, why: 'ok' });
  assert.deepEqual(b({ flaggedEnumeration: true }), { allowed: 0, why: 'flagged' });
  assert.deepEqual(b({ requested: 0 }), { allowed: 0, why: 'ok' }); assert.deepEqual(b({ requested: -5, uploadedLast24h: -50 }), { allowed: 0, why: 'ok' });
  assert.deepEqual(b({ uploadedLast24h: 4000, requested: 400 }), { allowed: 400, why: 'ok' });
  assert.deepEqual(b({ uploadedLast24h: 4500, requested: 600 }), { allowed: 500, why: 'daily_cap' });
  assert.equal(BUDGET.perDay, 5000);
});

// ── who may be shown ──
const cand = (o: Partial<MatchCandidate> = {}): MatchCandidate => ({
  isSelf: false, suspended: false, blockedEitherWay: false, alreadyFollowing: false, requestPending: false, ageGroupMismatch: false,
  discoverability: 'everyone', candidateHasViewerNumber: false, dismissed: false, ...o,
});
test('matchRefusal: each rule on its own', () => {
  assert.equal(matchRefusal(cand()), null);
  assert.equal(matchRefusal(cand({ isSelf: true })), 'self'); assert.equal(matchRefusal(cand({ suspended: true })), 'suspended'); assert.equal(matchRefusal(cand({ blockedEitherWay: true })), 'blocked');
  assert.equal(matchRefusal(cand({ alreadyFollowing: true })), 'already_following'); assert.equal(matchRefusal(cand({ requestPending: true })), 'requested');
  assert.equal(matchRefusal(cand({ ageGroupMismatch: true })), 'age_mismatch'); assert.equal(matchRefusal(cand({ discoverability: 'nobody' })), 'nobody');
  assert.equal(matchRefusal(cand({ discoverability: 'nobody', candidateHasViewerNumber: true })), 'nobody');
  assert.equal(matchRefusal(cand({ discoverability: 'mutual' })), 'not_mutual'); assert.equal(matchRefusal(cand({ discoverability: 'mutual', candidateHasViewerNumber: true })), null);
  assert.equal(matchRefusal(cand({ discoverability: 'everyone', candidateHasViewerNumber: false })), null); assert.equal(matchRefusal(cand({ dismissed: true })), 'dismissed');
});
test('matchRefusal: the first reason wins', () => {
  const all = cand({ isSelf: true, suspended: true, blockedEitherWay: true, alreadyFollowing: true, requestPending: true, ageGroupMismatch: true, discoverability: 'nobody', dismissed: true });
  assert.equal(matchRefusal(all), 'self');
  assert.equal(matchRefusal({ ...all, isSelf: false }), 'suspended'); assert.equal(matchRefusal({ ...all, isSelf: false, suspended: false }), 'blocked');
  assert.equal(matchRefusal({ ...all, isSelf: false, suspended: false, blockedEitherWay: false }), 'already_following');
  assert.equal(matchRefusal({ ...all, isSelf: false, suspended: false, blockedEitherWay: false, alreadyFollowing: false }), 'requested');
  assert.equal(matchRefusal({ ...all, isSelf: false, suspended: false, blockedEitherWay: false, alreadyFollowing: false, requestPending: false }), 'age_mismatch');
  assert.equal(matchRefusal(cand({ discoverability: 'nobody', dismissed: true })), 'nobody'); assert.equal(matchRefusal(cand({ discoverability: 'mutual', dismissed: true })), 'not_mutual');
});
test('defaultDiscoverability: minors are never found by number', () => {
  assert.equal(defaultDiscoverability('minor'), 'nobody'); assert.equal(defaultDiscoverability('minor', 'everyone'), 'nobody');
  assert.equal(defaultDiscoverability('adult'), 'everyone'); assert.equal(defaultDiscoverability('adult', 'mutual'), 'mutual');
});

// ── the "who to follow" step ──
const ids = (xs: string[]): { id: string }[] => xs.map(id => ({ id }));
test('buildStarterFollowList: contacts first (capped), topics in turn, popular last, no duplicates', () => {
  const out = buildStarterFollowList({
    contacts: ids(['c1', 'c2', 'c3', 'c1']), byTopic: { music: ids(['m1', 'm2', 'c2', 'm3']), food: ids(['f1', 'f2']), tech: ids(['t1']) }, topicOrder: ['music', 'food', 'tech'],
    popular: ids(['p1', 'm1', 'p2']), limit: 10, maxContacts: 2, minPopular: 2,
  });
  assert.deepEqual(out.map(x => x.id), ['c1', 'c2', 'm1', 'f1', 't1', 'm2', 'f2', 'm3', 'p1', 'p2']);
  assert.deepEqual(out.map(x => x.source), ['contact', 'contact', 'interest', 'interest', 'interest', 'interest', 'interest', 'interest', 'popular', 'popular']);
  assert.deepEqual(out.filter(x => x.source === 'interest').map(x => x.topic), ['music', 'food', 'tech', 'music', 'food', 'music']);
  assert.equal(new Set(out.map(x => x.id)).size, out.length);
});
test('buildStarterFollowList: limits, exclusions, reserved room for popular, empty inputs', () => {
  const big = { contacts: ids(Array.from({ length: 50 }, (_, i) => `c${i}`)), byTopic: { a: ids(Array.from({ length: 50 }, (_, i) => `a${i}`)) }, topicOrder: ['a'], popular: ids(Array.from({ length: 50 }, (_, i) => `p${i}`)) };
  const d = buildStarterFollowList(big);
  assert.equal(d.length, 30); assert.equal(d.filter(x => x.source === 'contact').length, 12); assert.equal(d.filter(x => x.source === 'popular').length, 6); assert.equal(d.filter(x => x.source === 'interest').length, 12);
  assert.deepEqual(buildStarterFollowList({ ...big, limit: 5, minPopular: 0, maxContacts: 3 }).map(x => x.source), ['contact', 'contact', 'contact', 'interest', 'interest']);
  const ex = buildStarterFollowList({ contacts: ids(['c1', 'c2']), byTopic: {}, topicOrder: [], popular: ids(['p1']), excludeIds: new Set(['c1']) });
  assert.deepEqual(ex.map(x => x.id), ['c2', 'p1']);
  assert.deepEqual(buildStarterFollowList({ contacts: [], byTopic: {}, topicOrder: [], popular: [] }), []);
  const noTopics = buildStarterFollowList({ contacts: [], byTopic: {}, topicOrder: ['x'], popular: ids(['p1', 'p2', 'p3']), limit: 2 });
  assert.deepEqual(noTopics.map(x => x.id), ['p1', 'p2']);
  const fewContacts = buildStarterFollowList({ ...big, contacts: ids(['c1']), limit: 10, minPopular: 3 });
  assert.deepEqual([fewContacts.filter(x => x.source === 'contact').length, fewContacts.filter(x => x.source === 'interest').length, fewContacts.filter(x => x.source === 'popular').length], [1, 6, 3]);
  const skipDup = buildStarterFollowList({ contacts: ids(['x']), byTopic: { a: ids(['x', 'x', 'a1']) }, topicOrder: ['a'], popular: [], limit: 5 });
  assert.deepEqual(skipDup.map(x => x.id), ['x', 'a1']);
  const noPop = buildStarterFollowList({ contacts: [], byTopic: { a: ids(['a1', 'a2', 'a3', 'a4']) }, topicOrder: ['a'], popular: [], limit: 4, minPopular: 3 });
  assert.equal(noPop.length, 4);                                                                    // no popular accounts exist, so topics may use all the room
  const fewPop = buildStarterFollowList({ contacts: [], byTopic: { a: ids(['a1', 'a2', 'a3', 'a4']) }, topicOrder: ['a'], popular: ids(['p1']), limit: 4, minPopular: 3 });
  assert.deepEqual(fewPop.map(x => x.id), ['a1', 'a2', 'a3', 'p1']);                                // only one popular exists, so only one slot is kept for it
  const popSeen = buildStarterFollowList({ contacts: ids(['p1']), byTopic: { a: ids(['a1', 'a2', 'a3']) }, topicOrder: ['a'], popular: ids(['p1']), limit: 3, minPopular: 2 });
  assert.deepEqual(popSeen.map(x => x.id), ['p1', 'a1', 'a2']);                                     // a popular account already taken as a contact does not hold a slot
});

// ── which contacts screen ──
test('contactsAction: iPhone', () => {
  const a = (status: ContactsPlanInput['status'], ok: boolean): string => contactsAction({ platform: 'ios', status, explainerAccepted: ok });
  assert.equal(a('not_determined', false), 'show_explainer'); assert.equal(a('not_determined', true), 'request_permission');
  assert.equal(a('limited', false), 'show_explainer'); assert.equal(a('limited', true), 'sync_and_offer_more');
  assert.equal(a('authorized', false), 'show_explainer'); assert.equal(a('authorized', true), 'sync');
  assert.equal(a('denied', true), 'manual_with_settings_hint'); assert.equal(a('denied', false), 'manual_with_settings_hint');
  assert.equal(a('restricted', true), 'manual_only');
});
test('contactsAction: Android picker mode (no permission needed) and READ_CONTACTS mode', () => {
  const p = (status: ContactsPlanInput['status'], ok: boolean, mode?: 'picker' | 'read_contacts'): string => contactsAction({ platform: 'android', status, explainerAccepted: ok, androidMode: mode });
  assert.equal(p('not_determined', false), 'show_explainer'); assert.equal(p('not_determined', true), 'open_picker'); assert.equal(p('denied', true, 'picker'), 'open_picker');
  assert.equal(p('not_determined', false, 'read_contacts'), 'show_explainer'); assert.equal(p('not_determined', true, 'read_contacts'), 'request_permission');
  assert.equal(p('authorized', true, 'read_contacts'), 'sync'); assert.equal(p('authorized', false, 'read_contacts'), 'show_explainer');
  assert.equal(p('denied', true, 'read_contacts'), 'open_picker'); assert.equal(p('denied', false, 'read_contacts'), 'open_picker');
  assert.equal(p('restricted', true, 'read_contacts'), 'manual_only');
});
test('contactsAction: web has no address book; every platform has a way to continue', () => {
  for (const status of ['not_determined', 'limited', 'authorized', 'denied', 'restricted'] as const) assert.equal(contactsAction({ platform: 'web', status, explainerAccepted: true }), 'manual_only');
  const never = new Set(['request_permission']);
  for (const platform of ['ios', 'android'] as const) for (const status of ['denied', 'restricted'] as const) for (const ok of [true, false])
    assert.ok(!never.has(contactsAction({ platform, status, explainerAccepted: ok })), `${platform} ${status} must not ask again`);
});
