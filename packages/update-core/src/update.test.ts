import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseVersion, compareVersions, parsePolicy, pickNotes, rolloutBucket, inRollout, INSTALL_ID_RE, decideUpdate, afterLater, afterSkip, afterSoftShown,
  UPDATE_START, SOFT_COOLDOWN_MS, MAX_SNOOZE_MS, SNOOZE_MS, shouldCheckPolicy, CHECK_MIN_MS, serverGate, storeLink, androidFlow,
  parseWebVersion, decideWebUpdate, afterWebLater, shouldPollWeb, chunkErrorAction, WEB_UPDATE_START, WEB_SNOOZE_MS, WEB_POLL_MIN_MS, CHUNK_RELOAD_GAP_MS,
  LANGS, PLATFORMS,
  type VersionPolicy, type Installed, type UpdateState, type Ctx, type Result, type Platform,
} from './update.js';

const val = <T>(r: Result<T>): T => { assert.equal(r.ok, true, JSON.stringify(r)); return (r as { value: T }).value; };
const code = <T>(r: Result<T>): string => { assert.equal(r.ok, false, JSON.stringify(r)); return (r as { code: string }).code; };
const NOW = Date.UTC(2026, 11, 29, 12, 0, 0);
const H = 3_600_000, D = 24 * H;
const ID = 'AAAAAAAAAAAAAAAAAAAAAA';

const policy = (o: Partial<VersionPolicy> = {}): VersionPolicy =>
  ({ platform: 'android', latest: '2.0.0', recommended: null, minSupported: '1.0.0', blocked: [], nextMin: null, minOs: null, rolloutPercent: 100, requireVersionHeader: false, notes: {}, ...o });
const inst = (version: string, o: Partial<Installed> = {}): Installed => ({ platform: 'android', version, osVersion: '14', installId: ID, ...o });
const ctx = (o: Partial<Ctx> = {}): Ctx => ({ now: NOW, store: 'confirmed', busy: false, ...o });
const st = (o: Partial<UpdateState> = {}): UpdateState => ({ ...UPDATE_START, ...o });

// ── versions ──
test('versions: 1 to 4 plain numbers are accepted, everything else is refused', () => {
  assert.deepEqual(parseVersion('14'), [14]); assert.deepEqual(parseVersion('1.4'), [1, 4]); assert.deepEqual(parseVersion('1.4.2'), [1, 4, 2]); assert.deepEqual(parseVersion('1.4.2.7'), [1, 4, 2, 7]);
  assert.deepEqual(parseVersion('0.0.1'), [0, 0, 1]); assert.deepEqual(parseVersion('99999.99999'), [99999, 99999]);
  for (const bad of ['', '1.', '.1', '1..2', '1.2.3.4.5', '01.2', '1.02', 'v1.2', '1.2-beta', '1.2.x', '100000.1', ' 1.2', '1.2 ', '١.٢', '1,2', '-1.2']) assert.equal(parseVersion(bad), null, bad);
  for (const bad of [null, undefined, 1, 1.2, {}, ['1.2']]) assert.equal(parseVersion(bad), null);
});
test('versions: the size limits are exact (5 digits, 4 parts), later parts too', () => {
  assert.notEqual(parseVersion('99999.99999.99999.99999'), null); assert.equal(parseVersion('100000'), null); assert.equal(parseVersion('1.100000'), null); assert.equal(parseVersion('1.2.100000'), null);
  assert.equal(parseVersion('1.2.3.100000'), null); assert.equal(parseVersion('1.00'), null); assert.equal(parseVersion('1.2.03'), null); assert.notEqual(parseVersion('1.0.0.0'), null);
});
test('versions compare number by number, and missing parts count as zero', () => {
  const c = (a: string, b: string) => compareVersions(parseVersion(a)!, parseVersion(b)!);
  assert.equal(c('1.10', '1.9'), 1); assert.equal(c('1.9', '1.10'), -1); assert.equal(c('1.2', '1.2.0'), 0); assert.equal(c('1.2.0.0', '1.2'), 0);
  assert.equal(c('2', '1.99.99'), 1); assert.equal(c('1.2.3', '1.2.4'), -1); assert.equal(c('1.2.3.1', '1.2.3'), 1); assert.equal(c('1.2.3', '1.2.3.1'), -1); assert.equal(c('3.0', '3.0'), 0);
  assert.equal(c('10.0.0', '9.9.9'), 1);
});

// ── the policy from the server ──
test('a good policy is accepted and rebuilt field by field', () => {
  const p = val(parsePolicy({ platform: 'ios', latest: '2.1.0', recommended: '2.0.0', minSupported: '1.5', blocked: ['1.6.0'], nextMin: { version: '2.0.0', after: 5 }, minOs: '15.0', rolloutPercent: 25,
    requireVersionHeader: true, notes: { en: ['A', 'B'], ckb: ['x'] }, extra: 'drop me', __proto__: { evil: 1 } }, 'ios'));
  assert.deepEqual(p, { platform: 'ios', latest: '2.1.0', recommended: '2.0.0', minSupported: '1.5', blocked: ['1.6.0'], nextMin: { version: '2.0.0', after: 5 }, minOs: '15.0', rolloutPercent: 25, requireVersionHeader: true, notes: { ckb: ['x'], en: ['A', 'B'] } });
  assert.equal('extra' in p, false);
  const small = val(parsePolicy({ platform: 'web', latest: '5', minSupported: '5', rolloutPercent: 0 }, 'web'));
  assert.deepEqual(small, { platform: 'web', latest: '5', recommended: null, minSupported: '5', blocked: [], nextMin: null, minOs: null, rolloutPercent: 0, requireVersionHeader: false, notes: {} });
});
test('a bad policy is refused with a clear code (the app then keeps the last good one)', () => {
  const g = (o: Record<string, unknown>) => ({ platform: 'android', latest: '2.0.0', minSupported: '1.0.0', rolloutPercent: 100, ...o });
  const c = (raw: unknown) => code(parsePolicy(raw, 'android'));
  assert.equal(c(null), 'shape'); assert.equal(c([]), 'shape'); assert.equal(c('x'), 'shape');
  assert.equal(c(g({ platform: 'ios' })), 'platform'); assert.equal(c(g({ latest: 'x' })), 'latest'); assert.equal(c(g({ minSupported: '' })), 'min_supported');
  assert.equal(c(g({ minSupported: '2.0.1' })), 'min_above_latest'); assert.equal(val(parsePolicy(g({ minSupported: '2.0' }), 'android')).minSupported, '2.0');
  assert.equal(c(g({ recommended: 'x' })), 'recommended'); assert.equal(c(g({ recommended: '2.0.1' })), 'recommended'); assert.equal(val(parsePolicy(g({ recommended: '2.0.0' }), 'android')).recommended, '2.0.0');
  assert.equal(c(g({ blocked: 'x' })), 'blocked'); assert.equal(c(g({ blocked: ['x'] })), 'blocked'); assert.equal(c(g({ blocked: Array(51).fill('1.1.0') })), 'blocked');
  assert.equal(val(parsePolicy(g({ blocked: Array(50).fill('1.1.0') }), 'android')).blocked.length, 50); assert.equal(c(g({ blocked: ['2.0'] })), 'blocked_latest'); assert.equal(c(g({ blocked: ['1.1', '2.0.1'] })), 'blocked_latest'); assert.deepEqual(val(parsePolicy(g({ blocked: ['1.9.9.9'] }), 'android')).blocked, ['1.9.9.9']);
  assert.equal(c(g({ nextMin: 'x' })), 'next_min'); assert.equal(c(g({ nextMin: { version: '2.0.1', after: 1 } })), 'next_min'); assert.equal(c(g({ nextMin: { version: 'x', after: 1 } })), 'next_min');
  assert.equal(c(g({ nextMin: { version: '1.5', after: -1 } })), 'next_min'); assert.equal(c(g({ nextMin: { version: '1.5', after: 1.5 } })), 'next_min'); assert.equal(c(g({ nextMin: { version: '1.5', after: '1' } })), 'next_min');
  assert.equal(c(g({ nextMin: [] })), 'next_min');
  assert.deepEqual(val(parsePolicy(g({ nextMin: { version: '2.0.0', after: 0 } }), 'android')).nextMin, { version: '2.0.0', after: 0 });
  assert.equal(c(g({ minOs: 'x' })), 'min_os');
  for (const r of [-1, 101, 1.5, '50', null, NaN]) assert.equal(c(g({ rolloutPercent: r })), 'rollout');
  assert.equal(c({ platform: 'android', latest: '2.0.0', minSupported: '1.0.0' }), 'rollout');
  assert.equal(c(g({ notes: 'x' })), 'notes'); assert.equal(c(g({ notes: [] })), 'notes'); assert.equal(c(g({ notes: { en: 'x' } })), 'notes'); assert.equal(c(g({ notes: { en: [1] } })), 'notes');
});
test('policy: only a real `true` turns on "refuse unversioned clients"', () => {
  const g = (v: unknown) => val(parsePolicy({ platform: 'android', latest: '2.0.0', minSupported: '1.0.0', rolloutPercent: 100, requireVersionHeader: v }, 'android')).requireVersionHeader;
  assert.equal(g(true), true); for (const v of [1, 'true', 'yes', {}, [], null, undefined, false]) assert.equal(g(v), false, String(v));
  const n = (v: unknown) => parsePolicy({ platform: 'android', latest: '2.0.0', minSupported: '1.0.0', rolloutPercent: 100, nextMin: v }, 'android');
  for (const v of [5, 'x', true, [], {}, { version: '1.8.0' }]) assert.equal(code(n(v)), 'next_min', String(v));
});
test('"what\'s new" lines are cleaned and limited', () => {
  const p = val(parsePolicy({ platform: 'android', latest: '2.0.0', minSupported: '1.0.0', rolloutPercent: 100,
    notes: { en: ['  Faster\u0000 reels  ', '', '   ', 'a\u202Eb', 'x'.repeat(200), '4', '5', '6', '7'], kmr: ['', ' '], zz: ['no'] } }, 'android'));
  assert.deepEqual(p.notes.en, ['Faster reels', 'a b', 'x'.repeat(140), '4', '5']);
  assert.equal('kmr' in p.notes, false); assert.equal('zz' in p.notes, false);
  const one = (t: string) => val(parsePolicy({ platform: 'android', latest: '2.0.0', minSupported: '1.0.0', rolloutPercent: 100, notes: { en: [t] } }, 'android')).notes.en![0];
  assert.equal(one('a\u00A0\u00A0\u2003b'), 'a b', 'wide spaces collapse'); assert.equal(one('a\u2066b\u2069c\u2067d\u2068e'), 'a b c d e', 'all four isolates'); assert.equal(one('a\u202Ab\u202Bc\u202Cd\u202De'), 'a b c d e', 'all five embeddings');
  assert.equal(one('a\u200Bb\u200Ec\u200Fd\uFEFFe'), 'a b c d e'); assert.equal(one('a\tb\nc'), 'a b c');
  assert.deepEqual(val(parsePolicy({ platform: 'android', latest: '2.0.0', minSupported: '1.0.0', rolloutPercent: 100, notes: { ar: ['😀'.repeat(141)] } }, 'android')).notes.ar, ['😀'.repeat(140)]);
});
test('notes come in the person\'s language, then English, then any language', () => {
  const n = { ckb: ['a'], en: ['b'], ar: ['c'] };
  assert.deepEqual(pickNotes(n, 'ckb'), ['a']); assert.deepEqual(pickNotes(n, 'ar'), ['c']); assert.deepEqual(pickNotes(n, 'kmr'), ['b']); assert.deepEqual(pickNotes(n, 'fr'), ['b']);
  assert.deepEqual(pickNotes({ ar: ['c'] }, 'ckb'), ['c']); assert.deepEqual(pickNotes({ kmr: ['k'] }, 'en'), ['k']); assert.deepEqual(pickNotes({}, 'en'), []);
  assert.deepEqual(pickNotes({ ckb: [], en: ['b'] }, 'ckb'), ['b']); assert.deepEqual(pickNotes(n, '__proto__'), ['b']); assert.deepEqual(pickNotes(n, 'constructor'), ['b']);
});

// ── staged rollout ──
test('rollout: the same install gets the same answer, and a new version reshuffles', () => {
  assert.equal(rolloutBucket(ID, '2.0.0'), rolloutBucket(ID, '2.0.0'));
  assert.deepEqual([rolloutBucket(ID, '2.0.0'), rolloutBucket('abcdefghijklmnopqrstuv', '2.0.0'), rolloutBucket(ID, '2.0.1'), rolloutBucket('_-_-_-_-_-_-_-_-_-_-_-', '10.2')], [37, 68, 18, 82]);
  let moved = 0; for (let i = 0; i < 200; i++) { const id = i.toString(36).padStart(22, 'A'); if (rolloutBucket(id, '2.0.0') !== rolloutBucket(id, '2.0.1')) moved++; }
  assert.ok(moved > 150, String(moved));
});
test('rollout: percentages are close to what was asked', () => {
  const ids = Array.from({ length: 4000 }, (_, i) => i.toString(36).padStart(22, 'B'));
  for (const pct of [1, 10, 50, 90]) {
    const n = ids.filter(id => inRollout(id, '3.1.4', pct)).length;
    assert.ok(Math.abs(n / 4000 * 100 - pct) < 3, `${pct} -> ${n / 40}`);
  }
  const seen = new Set(ids.map(id => rolloutBucket(id, '3.1.4'))); assert.equal(seen.size, 100);
});
test('rollout: an install id is exactly 22 letters, digits, "_" or "-"', () => {
  assert.equal(inRollout('_-_-_-_-_-_-_-_-_-_-_-', '2.0.0', 99), true, 'a "-" is allowed (bucket 18)'); assert.equal(inRollout('abcdefghijklmnopqrstu', '2.0.0', 99), false, '21 characters');
  assert.equal(inRollout('abcdefghijklmnopqrstuvw', '2.0.0', 99), false, '23 characters'); assert.equal(INSTALL_ID_RE.test('_-_-_-_-_-_-_-_-_-_-_-'), true);
});
test('rollout: 0 is nobody, 100 is everybody, a missing or bad id is only in at 100', () => {
  assert.equal(inRollout(ID, '2.0.0', 0), false); assert.equal(inRollout(ID, '2.0.0', -5), false); assert.equal(inRollout(ID, '2.0.0', NaN), false);
  assert.equal(inRollout(ID, '2.0.0', 100), true); assert.equal(inRollout(ID, '2.0.0', 250), true);
  for (const bad of [null, '', 'short', ID + 'A', ID.slice(0, 21) + '!']) { assert.equal(inRollout(bad, '2.0.0', 99), false, String(bad)); assert.equal(inRollout(bad, '2.0.0', 100), true); }
  assert.equal(inRollout(ID, '2.0.0', 38), true); assert.equal(inRollout(ID, '2.0.0', 37), false);   // this install's bucket is 37
  assert.equal(INSTALL_ID_RE.test(ID), true);
});

// ── the decision ──
test('nothing to do: up to date, newer than the store, bad input, wrong platform', () => {
  const d = (v: string, p = policy()) => decideUpdate(inst(v), p, st(), ctx());
  assert.deepEqual(d('2.0.0'), { level: 'none', reason: 'up_to_date', target: null, canUpdate: true, canSkip: false, canSnooze: false, deadline: null, defer: false });
  assert.equal(d('2.0').reason, 'up_to_date'); assert.equal(d('2.0.1').reason, 'up_to_date'); assert.equal(d('3.0.0').level, 'none');
  assert.equal(d('x').reason, 'invalid_input'); assert.equal(decideUpdate(inst('1.0.0'), policy({ latest: 'x' }), st(), ctx()).reason, 'invalid_input');
  assert.equal(decideUpdate(inst('1.0.0'), policy({ minSupported: 'x' }), st(), ctx()).reason, 'invalid_input');
  assert.equal(decideUpdate(inst('1.0.0', { platform: 'ios' }), policy(), st(), ctx()).reason, 'invalid_input');
  assert.equal(decideUpdate(inst('1.0.0'), policy(), st(), ctx({ now: NaN })).reason, 'invalid_input');
  assert.equal(decideUpdate(inst('2.0.0'), policy({ blocked: ['2.0.0'] }), st(), ctx()).reason, 'invalid_input');
});
test('a newer version that is not recommended is a quiet nudge that can be skipped or snoozed', () => {
  assert.deepEqual(decideUpdate(inst('1.9.9'), policy(), st(), ctx()), { level: 'nudge', reason: 'available', target: '2.0.0', canUpdate: true, canSkip: true, canSnooze: true, deadline: null, defer: false });
  assert.equal(decideUpdate(inst('1.9.9'), policy({ recommended: '1.9.9' }), st(), ctx()).level, 'nudge');   // already at the recommended version
});
test('below the recommended version the sheet is soft: it can be snoozed but not skipped', () => {
  assert.deepEqual(decideUpdate(inst('1.5.0'), policy({ recommended: '1.8.0' }), st(), ctx()), { level: 'soft', reason: 'recommended', target: '2.0.0', canUpdate: true, canSkip: false, canSnooze: true, deadline: null, defer: false });
  assert.equal(decideUpdate(inst('1.7.9'), policy({ recommended: '1.8' }), st(), ctx()).level, 'soft'); assert.equal(decideUpdate(inst('1.8.0'), policy({ recommended: '1.8' }), st(), ctx()).level, 'nudge');
});
test('below the minimum, or a blocked version, the person must update', () => {
  const f = (v: string, o: Partial<VersionPolicy>, c: Partial<Ctx> = {}, i: Partial<Installed> = {}) => decideUpdate(inst(v, i), policy(o), st(), ctx(c));
  assert.deepEqual(f('1.4.0', { minSupported: '1.5.0' }), { level: 'force', reason: 'below_min', target: '2.0.0', canUpdate: true, canSkip: false, canSnooze: false, deadline: null, defer: false });
  assert.equal(f('1.5.0', { minSupported: '1.5.0' }).level, 'nudge'); assert.equal(f('1.4.9.9', { minSupported: '1.5' }).level, 'force');
  assert.deepEqual(f('1.6.0', { minSupported: '1.5.0', blocked: ['1.6.0'] }), { level: 'force', reason: 'blocked', target: '2.0.0', canUpdate: true, canSkip: false, canSnooze: false, deadline: null, defer: false });
  assert.equal(f('1.6.1', { blocked: ['1.6.0'] }).level, 'nudge'); assert.equal(f('1.6', { blocked: ['1.6.0'] }).reason, 'blocked'); assert.equal(f('1.4.0', { minSupported: '1.5.0', blocked: ['1.4.0'] }).reason, 'blocked');
  assert.equal(f('1.4.0', { minSupported: '1.5.0', rolloutPercent: 0 }).level, 'force', 'the rollout never applies to force');
  assert.equal(f('1.4.0', { minSupported: '1.5.0' }, { store: 'unknown' }).level, 'force', 'an offline store lookup never lets a forced person off');
  assert.equal(f('1.4.0', { minSupported: '1.5.0' }, {}, { installId: null }).level, 'force');
  assert.equal(f('1.4.0', { minSupported: '1.5.0', blocked: ['bad', '1.4.0'] }).reason, 'blocked'); assert.equal(f('1.4.1', { blocked: ['bad'] }).level, 'nudge');
});
test('a pre-announced deadline: soft before the date (with the date), force after it', () => {
  const next = { version: '1.8.0', after: NOW + 10 * D };
  assert.deepEqual(decideUpdate(inst('1.7.0'), policy({ nextMin: next }), st(), ctx()), { level: 'soft', reason: 'recommended', target: '2.0.0', canUpdate: true, canSkip: false, canSnooze: true, deadline: NOW + 10 * D, defer: false });
  assert.equal(decideUpdate(inst('1.8.0'), policy({ nextMin: next }), st(), ctx()).level, 'nudge');
  assert.equal(decideUpdate(inst('1.7.0'), policy({ nextMin: { version: '1.8.0', after: NOW } }), st(), ctx()).reason, 'scheduled_min');
  assert.equal(decideUpdate(inst('1.7.0'), policy({ nextMin: { version: '1.8.0', after: NOW } }), st(), ctx()).level, 'force');
  assert.equal(decideUpdate(inst('1.7.0'), policy({ nextMin: { version: '1.8.0', after: NOW + 1 } }), st(), ctx()).level, 'soft');
  assert.equal(decideUpdate(inst('1.7.0'), policy({ minSupported: '1.7.5', nextMin: { version: '1.8.0', after: NOW } }), st(), ctx()).reason, 'below_min');
  assert.equal(decideUpdate(inst('1.7.0'), policy({ nextMin: { version: 'x', after: NOW } }), st(), ctx()).level, 'nudge');
});
test('a phone too old for the new version: forced people see an explanation, others are left alone', () => {
  const old = { osVersion: '12' }; const p = { minOs: '13' };
  assert.deepEqual(decideUpdate(inst('1.4.0', old), policy({ ...p, minSupported: '1.5.0' }), st(), ctx()), { level: 'force', reason: 'os_unsupported', target: '2.0.0', canUpdate: false, canSkip: false, canSnooze: false, deadline: null, defer: false });
  assert.deepEqual(decideUpdate(inst('1.9.0', old), policy(p), st(), ctx()), { level: 'none', reason: 'os_unsupported', target: null, canUpdate: true, canSkip: false, canSnooze: false, deadline: null, defer: false });
  assert.equal(decideUpdate(inst('1.9.0', { osVersion: '13' }), policy(p), st(), ctx()).level, 'nudge');
  assert.equal(decideUpdate(inst('1.9.0', { osVersion: '13.0.1' }), policy(p), st(), ctx()).level, 'nudge');
  assert.equal(decideUpdate(inst('1.9.0', { osVersion: null }), policy(p), st(), ctx()).level, 'nudge', 'an unknown OS version is assumed fine');
  assert.equal(decideUpdate(inst('1.9.0', { osVersion: 'weird' }), policy(p), st(), ctx()).level, 'nudge');
  assert.equal(decideUpdate(inst('1.9.0', old), policy({ minOs: null }), st(), ctx()).level, 'nudge');
});
test('the store must really have the new version before a soft or quiet prompt, and a forced person is told when it is not there yet', () => {
  assert.equal(decideUpdate(inst('1.9.0'), policy(), st(), ctx({ store: 'missing' })).reason, 'store_not_ready');
  assert.equal(decideUpdate(inst('1.9.0'), policy(), st(), ctx({ store: 'unknown' })).reason, 'store_not_ready');
  assert.equal(decideUpdate(inst('1.9.0'), policy({ recommended: '2.0.0' }), st(), ctx({ store: 'unknown' })).level, 'none');
  assert.deepEqual(decideUpdate(inst('1.4.0'), policy({ minSupported: '1.5.0' }), st(), ctx({ store: 'missing' })), { level: 'force', reason: 'store_not_ready', target: '2.0.0', canUpdate: false, canSkip: false, canSnooze: false, deadline: null, defer: false });
  assert.deepEqual(decideUpdate(inst('1.4.0'), policy({ minSupported: '1.5.0' }), st(), ctx({ store: 'unknown' })), { level: 'force', reason: 'below_min', target: '2.0.0', canUpdate: true, canSkip: false, canSnooze: false, deadline: null, defer: false }, 'offline never lets a forced person off');
  for (const store of ['missing', 'unknown'] as const) {
    assert.equal(decideUpdate(inst('1.9.0', { platform: 'web' }), policy({ platform: 'web' }), st(), ctx({ store })).level, 'nudge', 'web has no store');
    assert.equal(decideUpdate(inst('1.4.0', { platform: 'web' }), policy({ platform: 'web', minSupported: '1.5.0' }), st(), ctx({ store })).canUpdate, true);
  }
  assert.equal(decideUpdate(inst('1.9.0', { platform: 'ios' }), policy({ platform: 'ios' }), st(), ctx()).level, 'nudge');
});
test('rollout limits who hears about a normal update, never a forced one', () => {
  assert.equal(decideUpdate(inst('1.9.0'), policy({ rolloutPercent: 0 }), st(), ctx()).reason, 'not_in_rollout');
  assert.equal(decideUpdate(inst('1.9.0'), policy({ rolloutPercent: 37 }), st(), ctx()).reason, 'not_in_rollout');
  assert.equal(decideUpdate(inst('1.9.0'), policy({ rolloutPercent: 38 }), st(), ctx()).level, 'nudge');
  assert.equal(decideUpdate(inst('1.9.0', { installId: null }), policy({ rolloutPercent: 99 }), st(), ctx()).reason, 'not_in_rollout');
  assert.equal(decideUpdate(inst('1.9.0', { installId: null }), policy({ rolloutPercent: 100 }), st(), ctx()).level, 'nudge');
});
test('skip hides a quiet nudge for that version only, and cannot hide a soft sheet', () => {
  assert.equal(decideUpdate(inst('1.9.0'), policy(), st({ skippedVersion: '2.0.0' }), ctx()).reason, 'skipped');
  assert.equal(decideUpdate(inst('1.9.0'), policy(), st({ skippedVersion: '1.9.9' }), ctx()).level, 'nudge');
  assert.equal(decideUpdate(inst('1.9.0'), policy({ latest: '2.1.0' }), st({ skippedVersion: '2.0.0' }), ctx()).level, 'nudge');
  assert.equal(decideUpdate(inst('1.5.0'), policy({ recommended: '1.8.0' }), st({ skippedVersion: '2.0.0' }), ctx()).level, 'soft');
  assert.equal(decideUpdate(inst('1.4.0'), policy({ minSupported: '1.5.0' }), st({ skippedVersion: '2.0.0' }), ctx()).level, 'force');
});
test('snooze hides the prompt until the time passes, for that version only, and a wrong clock cannot hide it for ever', () => {
  const s = st({ snoozedVersion: '2.0.0', snoozeUntil: NOW + H, snoozeCount: 1 });
  assert.equal(decideUpdate(inst('1.9.0'), policy(), s, ctx()).reason, 'snoozed');
  assert.equal(decideUpdate(inst('1.9.0'), policy(), s, ctx({ now: NOW + H - 1 })).reason, 'snoozed');
  assert.equal(decideUpdate(inst('1.9.0'), policy(), s, ctx({ now: NOW + H })).level, 'nudge');
  assert.equal(decideUpdate(inst('1.9.0'), policy({ latest: '2.1.0' }), s, ctx()).level, 'nudge');
  assert.equal(decideUpdate(inst('1.5.0'), policy({ recommended: '1.8.0' }), s, ctx()).reason, 'snoozed');
  assert.equal(decideUpdate(inst('1.9.0'), policy(), st({ snoozedVersion: '2.0.0', snoozeUntil: NOW + MAX_SNOOZE_MS }), ctx()).reason, 'snoozed');
  assert.equal(decideUpdate(inst('1.9.0'), policy(), st({ snoozedVersion: '2.0.0', snoozeUntil: NOW + MAX_SNOOZE_MS + 1 }), ctx()).level, 'nudge');
  assert.equal(decideUpdate(inst('1.4.0'), policy({ minSupported: '1.5.0' }), s, ctx()).level, 'force', 'snooze never hides a forced update');
});
test('a soft sheet is not shown twice in 12 hours, even if the person closed the app instead of tapping Later', () => {
  const p = policy({ recommended: '2.0.0' });
  assert.equal(decideUpdate(inst('1.0.0'), p, st({ lastSoftAt: NOW - H }), ctx()).reason, 'cooldown');
  assert.equal(decideUpdate(inst('1.0.0'), p, st({ lastSoftAt: NOW - SOFT_COOLDOWN_MS + 1 }), ctx()).reason, 'cooldown');
  assert.equal(decideUpdate(inst('1.0.0'), p, st({ lastSoftAt: NOW - SOFT_COOLDOWN_MS }), ctx()).level, 'soft');
  assert.equal(decideUpdate(inst('1.0.0'), p, st({ lastSoftAt: NOW }), ctx()).reason, 'cooldown');
  assert.equal(decideUpdate(inst('1.0.0'), p, st({ lastSoftAt: NOW + D }), ctx()).level, 'soft', 'a clock that went backwards does not hide the sheet');
  assert.equal(decideUpdate(inst('1.9.0'), policy(), st({ lastSoftAt: NOW - H }), ctx()).level, 'nudge', 'the quiet nudge has no cooldown');
  assert.equal(decideUpdate(inst('1.4.0'), policy({ minSupported: '1.5.0' }), st({ lastSoftAt: NOW - H }), ctx()).level, 'force');
});
test('when the person is busy the answer is the same, with defer set', () => {
  for (const [v, o] of [['1.9.0', {}], ['1.5.0', { recommended: '1.8.0' }], ['1.4.0', { minSupported: '1.5.0' }]] as const) {
    const a = decideUpdate(inst(v), policy(o), st(), ctx()), b = decideUpdate(inst(v), policy(o), st(), ctx({ busy: true }));
    assert.deepEqual({ ...b, defer: false }, a); assert.equal(a.defer, false); assert.equal(b.defer, true);
  }
  assert.equal(decideUpdate(inst('2.0.0'), policy(), st(), ctx({ busy: true })).defer, false);
});

// ── what happens after the person answers ──
test('"Later" waits 1 day, then 3, then 7, and starts again for a new version', () => {
  let s = UPDATE_START; const waits: number[] = [];
  for (let i = 0; i < 5; i++) { s = afterLater(s, '2.0.0', NOW, null); waits.push(s.snoozeUntil - NOW); }
  assert.deepEqual(waits, [D, 3 * D, 7 * D, 7 * D, 7 * D]); assert.equal(s.snoozeCount, 5); assert.equal(s.snoozedVersion, '2.0.0'); assert.deepEqual([...SNOOZE_MS], [D, 3 * D, 7 * D]);
  const t = afterLater(s, '2.1.0', NOW, null); assert.equal(t.snoozeCount, 1); assert.equal(t.snoozeUntil - NOW, D); assert.equal(t.snoozedVersion, '2.1.0');
  assert.equal(MAX_SNOOZE_MS, 7 * D);
});
test('a near deadline shortens the wait, but never below one hour', () => {
  const w = (count: number, deadline: number) => afterLater(st({ snoozedVersion: '2.0.0', snoozeCount: count }), '2.0.0', NOW, deadline).snoozeUntil - NOW;
  assert.equal(w(2, NOW + 30 * D), 7 * D); assert.equal(w(2, NOW + 5 * D), 4 * D); assert.equal(w(0, NOW + 2 * D), D); assert.equal(w(0, NOW + 25 * H), H); assert.equal(w(0, NOW + H), H); assert.equal(w(0, NOW - D), H);
  assert.equal(w(2, NOW + 8 * D), 7 * D); assert.equal(w(1, NOW + 3 * D + 6 * H), 2 * D + 6 * H);
});
test('skipping and showing only change their own fields', () => {
  const s = st({ snoozedVersion: '1', snoozeCount: 2, snoozeUntil: 5, lastSoftAt: 7 });
  assert.deepEqual(afterSkip(s, '2.0.0'), { ...s, skippedVersion: '2.0.0' });
  assert.deepEqual(afterSoftShown(s, NOW), { ...s, lastSoftAt: NOW });
  assert.deepEqual(UPDATE_START, { snoozedVersion: null, snoozeUntil: 0, snoozeCount: 0, skippedVersion: null, lastSoftAt: null });
});
test('a full story: soft sheet, Later, wait, soft again, update', () => {
  const p = policy({ recommended: '2.0.0' }); let s = UPDATE_START; let now = NOW;
  let d = decideUpdate(inst('1.0.0'), p, s, ctx({ now })); assert.equal(d.level, 'soft');
  s = afterSoftShown(s, now); s = afterLater(s, d.target!, now, d.deadline);
  assert.equal(decideUpdate(inst('1.0.0'), p, s, ctx({ now: now + 2 * H })).reason, 'snoozed');
  now += D + H; d = decideUpdate(inst('1.0.0'), p, s, ctx({ now })); assert.equal(d.level, 'soft');
  s = afterSoftShown(s, now); s = afterLater(s, d.target!, now, null); assert.equal(s.snoozeUntil - now, 3 * D);
  assert.equal(decideUpdate(inst('2.0.0'), p, s, ctx({ now })).level, 'none');
});

// ── asking the server ──
test('how often the app asks the server for the policy', () => {
  assert.deepEqual({ ...CHECK_MIN_MS }, { launch: H, foreground: 6 * H, manual: 0, api_upgrade_required: 0 });
  assert.equal(shouldCheckPolicy('launch', null, NOW), true); assert.equal(shouldCheckPolicy('foreground', null, NOW), true);
  assert.equal(shouldCheckPolicy('launch', NOW - H + 1, NOW), false); assert.equal(shouldCheckPolicy('launch', NOW - H, NOW), true);
  assert.equal(shouldCheckPolicy('foreground', NOW - 6 * H + 1, NOW), false); assert.equal(shouldCheckPolicy('foreground', NOW - 6 * H, NOW), true);
  assert.equal(shouldCheckPolicy('manual', NOW, NOW), true); assert.equal(shouldCheckPolicy('api_upgrade_required', NOW, NOW), true);
  assert.equal(shouldCheckPolicy('launch', NOW + 1, NOW), true, 'a clock that went backwards'); assert.equal(shouldCheckPolicy('launch', NOW, NOW), false); assert.equal(shouldCheckPolicy('foreground', NOW, NOW), false);
});

// ── the server says no to old clients ──
test('the server refuses old, blocked and unversioned clients and names the version they need', () => {
  const p = policy({ minSupported: '1.5.0', blocked: ['1.6.0'] });
  assert.deepEqual(serverGate('1.4.9', p, NOW), { allow: false, code: 'upgrade_required', minVersion: '1.5.0' });
  assert.deepEqual(serverGate('1.5.0', p, NOW), { allow: true }); assert.deepEqual(serverGate('1.5', p, NOW), { allow: true }); assert.deepEqual(serverGate('3.0.0', p, NOW), { allow: true });
  assert.deepEqual(serverGate('1.6.0', p, NOW), { allow: false, code: 'upgrade_required', minVersion: '2.0.0' }); assert.deepEqual(serverGate('1.6', p, NOW), { allow: false, code: 'upgrade_required', minVersion: '2.0.0' });
  for (const v of [null, undefined, '', 'x', '1.5.0 ']) assert.deepEqual(serverGate(v, p, NOW), { allow: true }, String(v));
  const strict = policy({ minSupported: '1.5.0', requireVersionHeader: true });
  for (const v of [null, undefined, '', 'x']) assert.deepEqual(serverGate(v, strict, NOW), { allow: false, code: 'upgrade_required', minVersion: '1.5.0' }, String(v));
  assert.deepEqual(serverGate('1.5.0', strict, NOW), { allow: true });
});
test('a scheduled minimum starts to apply on its date', () => {
  const p = policy({ minSupported: '1.5.0', nextMin: { version: '1.8.0', after: NOW } });
  assert.deepEqual(serverGate('1.7.0', p, NOW), { allow: false, code: 'upgrade_required', minVersion: '1.8.0' });
  assert.deepEqual(serverGate('1.7.0', p, NOW - 1), { allow: true }); assert.deepEqual(serverGate('1.8.0', p, NOW), { allow: true });
  assert.deepEqual(serverGate('1.4.0', p, NOW - 1), { allow: false, code: 'upgrade_required', minVersion: '1.5.0' });
  const low = policy({ minSupported: '1.9.0', nextMin: { version: '1.8.0', after: NOW } });
  assert.deepEqual(serverGate('1.8.5', low, NOW), { allow: false, code: 'upgrade_required', minVersion: '1.9.0' });
  assert.deepEqual(serverGate('1.7.0', policy({ minSupported: '1.8', nextMin: { version: '1.8.0', after: NOW } }), NOW), { allow: false, code: 'upgrade_required', minVersion: '1.8' });
  assert.deepEqual(serverGate(null, policy({ minSupported: '1.5.0', requireVersionHeader: true, nextMin: { version: '1.8.0', after: NOW } }), NOW), { allow: false, code: 'upgrade_required', minVersion: '1.8.0' });
});
test('the app and the server agree: the server refuses exactly the versions the app would force', () => {
  const versions = ['0.9', '1.0.0', '1.4.9', '1.5.0', '1.5.1', '1.6.0', '1.7.9', '1.8.0', '1.9.9', '2.0.0'];
  const policies = [policy(), policy({ minSupported: '1.5.0' }), policy({ blocked: ['1.6.0', '1.0.0'] }), policy({ minSupported: '1.4.0', nextMin: { version: '1.8.0', after: NOW } }), policy({ nextMin: { version: '1.8.0', after: NOW + 1 } }), policy({ minSupported: '1.5.0', blocked: ['1.7.9'], nextMin: { version: '1.6.5', after: NOW - D } })];
  let refused = 0;
  for (const p of policies) for (const v of versions) {
    const g = serverGate(v, p, NOW), d = decideUpdate(inst(v), p, st(), ctx());
    if (cmpOk(v, p.latest)) assert.equal(!g.allow, d.level === 'force', `${v} ${JSON.stringify(p)}`);
    if (!g.allow) refused++;
  }
  assert.ok(refused > 10, String(refused));
  function cmpOk(v: string, latest: string) { return compareVersions(parseVersion(v)!, parseVersion(latest)!) < 0; }
});

// ── store links and Android ──
test('store links are built from the app\'s own ids and refuse anything odd', () => {
  const ids = { appleId: '6740123456', androidPackage: 'com.nibras.app' };
  assert.deepEqual(val(storeLink('ios', ids)), { primary: 'itms-apps://apps.apple.com/app/id6740123456', fallback: 'https://apps.apple.com/app/id6740123456' });
  assert.deepEqual(val(storeLink('android', ids)), { primary: 'market://details?id=com.nibras.app', fallback: 'https://play.google.com/store/apps/details?id=com.nibras.app' });
  assert.equal(code(storeLink('web', ids)), 'no_store');
  for (const a of ['', '12345', '1234567890123', '12a45678', '123456 7', '../123456', '0123456\n']) assert.equal(code(storeLink('ios', { ...ids, appleId: a })), 'bad_apple_id', a);
  assert.equal(val(storeLink('ios', { ...ids, appleId: '123456' })).primary.endsWith('id123456'), true); assert.equal(val(storeLink('ios', { ...ids, appleId: '123456789012' })).primary.endsWith('id123456789012'), true);
  for (const p of ['', 'nibras', 'com..app', 'com.1app', '.com.app', 'com.app.', 'com.app?x=1', 'com.app&x', 'com/app', 'com.a b', 'com.app\n', '1com.app', '_com.app', 'a.' + 'b'.repeat(150)]) assert.equal(code(storeLink('android', { ...ids, androidPackage: p })), 'bad_package', p);
  assert.equal(val(storeLink('android', { ...ids, androidPackage: 'A.b_c.D9' })).primary, 'market://details?id=A.b_c.D9');
  assert.equal(val(storeLink('android', { ...ids, androidPackage: 'a.' + 'b'.repeat(148) })).primary.length > 100, true);
});
test('Android: forced updates use the full-screen Play flow, soft ones never block the screen', () => {
  const both = { immediateAllowed: true, flexibleAllowed: true }, imm = { immediateAllowed: true, flexibleAllowed: false }, flex = { immediateAllowed: false, flexibleAllowed: true }, neither = { immediateAllowed: false, flexibleAllowed: false };
  assert.deepEqual((['none', 'nudge', 'soft', 'force'] as const).map(l => androidFlow(l, both)), ['none', 'flexible', 'flexible', 'immediate']);
  assert.deepEqual((['none', 'nudge', 'soft', 'force'] as const).map(l => androidFlow(l, imm)), ['none', 'store', 'store', 'immediate']);
  assert.deepEqual((['none', 'nudge', 'soft', 'force'] as const).map(l => androidFlow(l, flex)), ['none', 'flexible', 'flexible', 'flexible']);
  assert.deepEqual((['none', 'nudge', 'soft', 'force'] as const).map(l => androidFlow(l, neither)), ['none', 'store', 'store', 'store']);
});

// ── web ──
test('version.json is two whole numbers', () => {
  assert.deepEqual(val(parseWebVersion({ build: 120, minBuild: 100, other: 1 })), { build: 120, minBuild: 100 }); assert.deepEqual(val(parseWebVersion({ build: 0, minBuild: 0 })), { build: 0, minBuild: 0 });
  assert.equal(code(parseWebVersion(null)), 'shape'); assert.equal(code(parseWebVersion([])), 'shape'); assert.equal(code(parseWebVersion('x')), 'shape');
  for (const b of [-1, 1.5, '5', NaN, undefined, 2 ** 53]) assert.equal(code(parseWebVersion({ build: b, minBuild: 0 })), 'build');
  for (const m of [-1, 1.5, '5', undefined, 121]) assert.equal(code(parseWebVersion({ build: 120, minBuild: m })), 'min_build');
  assert.deepEqual(val(parseWebVersion({ build: 120, minBuild: 120 })), { build: 120, minBuild: 120 });
});
test('web: a new deploy is a soft toast, an old build below the minimum must refresh', () => {
  const W = { build: 120, minBuild: 110 }; const c = (o = {}) => ({ now: NOW, busy: false, hidden: false, ...o });
  assert.deepEqual(decideWebUpdate(120, W, WEB_UPDATE_START, c()), { level: 'none', reason: 'up_to_date', target: null, defer: false });
  assert.equal(decideWebUpdate(125, W, WEB_UPDATE_START, c()).reason, 'up_to_date');
  assert.deepEqual(decideWebUpdate(115, W, WEB_UPDATE_START, c()), { level: 'soft', reason: 'available', target: 120, defer: false });
  assert.deepEqual(decideWebUpdate(109, W, WEB_UPDATE_START, c()), { level: 'force', reason: 'below_min', target: 120, defer: false });
  assert.equal(decideWebUpdate(110, W, WEB_UPDATE_START, c()).level, 'soft');
  assert.equal(decideWebUpdate(115, W, WEB_UPDATE_START, c({ busy: true })).defer, true); assert.equal(decideWebUpdate(115, W, WEB_UPDATE_START, c({ hidden: true })).defer, true);
  assert.equal(decideWebUpdate(109, W, WEB_UPDATE_START, c({ busy: true })).defer, true); assert.equal(decideWebUpdate(109, W, WEB_UPDATE_START, c({ hidden: true })).defer, true);
  assert.equal(decideWebUpdate(120, W, WEB_UPDATE_START, c({ busy: true })).defer, false);
  for (const [cur, w] of [[-1, W], [1.5, W], [115, { build: -1, minBuild: 0 }], [115, { build: 120, minBuild: 1.5 }]] as const) assert.equal(decideWebUpdate(cur, w, WEB_UPDATE_START, c()).reason, 'invalid_input');
  assert.equal(decideWebUpdate(115, W, WEB_UPDATE_START, c({ now: NaN })).reason, 'invalid_input');
  assert.equal(decideWebUpdate(0, { build: 5, minBuild: 0 }, WEB_UPDATE_START, c()).level, 'soft', 'build 0 is a real build'); assert.equal(decideWebUpdate(0, { build: 0, minBuild: 0 }, WEB_UPDATE_START, c()).reason, 'up_to_date');
  assert.equal(decideWebUpdate(0, { build: 5, minBuild: 1 }, WEB_UPDATE_START, c()).level, 'force');
});
test('web: Later hides the toast for one hour for that build only, and never hides a forced refresh', () => {
  const W = { build: 120, minBuild: 110 }; const s = afterWebLater(120, NOW); const c = (now: number) => ({ now, busy: false, hidden: false });
  assert.deepEqual(s, { snoozedBuild: 120, snoozeUntil: NOW + WEB_SNOOZE_MS }); assert.equal(WEB_SNOOZE_MS, H);
  assert.equal(decideWebUpdate(115, W, s, c(NOW)).reason, 'snoozed', 'the full hour'); assert.equal(decideWebUpdate(115, W, s, c(NOW + 1)).reason, 'snoozed'); assert.equal(decideWebUpdate(115, W, s, c(NOW + H - 1)).reason, 'snoozed'); assert.equal(decideWebUpdate(115, W, s, c(NOW + H)).level, 'soft');
  assert.equal(decideWebUpdate(115, { build: 121, minBuild: 110 }, s, c(NOW + 1)).level, 'soft'); assert.equal(decideWebUpdate(109, W, s, c(NOW + 1)).level, 'force');
  assert.equal(decideWebUpdate(115, W, { snoozedBuild: 120, snoozeUntil: NOW + H + 1 }, c(NOW)).level, 'soft', 'a clock that went backwards');
});
test('web: poll version.json only in a visible tab, at most every 5 minutes', () => {
  assert.equal(WEB_POLL_MIN_MS, 300_000);
  assert.equal(shouldPollWeb(null, NOW, true), true); assert.equal(shouldPollWeb(null, NOW, false), false); assert.equal(shouldPollWeb(NOW - 10 * 60_000, NOW, false), false);
  assert.equal(shouldPollWeb(NOW, NOW, true), false); assert.equal(shouldPollWeb(NOW - 300_000 + 1, NOW, true), false); assert.equal(shouldPollWeb(NOW - 300_000, NOW, true), true); assert.equal(shouldPollWeb(NOW + 1, NOW, true), true);
});
test('web: a failed page chunk reloads once, then asks instead of looping', () => {
  assert.equal(CHUNK_RELOAD_GAP_MS, 300_000);
  assert.equal(chunkErrorAction(null, NOW, false), 'reload'); assert.equal(chunkErrorAction(NOW - 300_000, NOW, false), 'reload'); assert.equal(chunkErrorAction(NOW - 299_999, NOW, false), 'prompt');
  assert.equal(chunkErrorAction(NOW, NOW, false), 'prompt'); assert.equal(chunkErrorAction(NOW + 1, NOW, false), 'reload'); assert.equal(chunkErrorAction(null, NOW, true), 'prompt'); assert.equal(chunkErrorAction(NOW - D, NOW, true), 'prompt');
});
test('constants worth pinning', () => {
  assert.deepEqual([...PLATFORMS], ['ios', 'android', 'web']); assert.deepEqual([...LANGS], ['ckb', 'ar', 'kmr', 'en']); assert.equal(SOFT_COOLDOWN_MS, 12 * H);
  const p: Platform = 'ios'; assert.equal(policy({ platform: p }).platform, 'ios');
});
