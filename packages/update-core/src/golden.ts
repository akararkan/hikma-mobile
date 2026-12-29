// golden.ts — prints golden.json: the answers the Spring Boot port (and any other port) must reproduce byte for byte.
// Run: node out/golden.js > golden.json
import {
  parseVersion, compareVersions, parsePolicy, pickNotes, rolloutBucket, inRollout, decideUpdate, afterLater, shouldCheckPolicy, serverGate, storeLink, androidFlow,
  parseWebVersion, decideWebUpdate, shouldPollWeb, chunkErrorAction, UPDATE_START,
  type VersionPolicy, type Installed, type UpdateState, type CheckTrigger, type Level, type Platform,
} from './update.js';

const NOW = Date.UTC(2026, 11, 29, 12, 0, 0);
const H = 3_600_000, D = 24 * H;
const out: Record<string, unknown> = { now: NOW };

const versions = ['0', '1', '1.0', '1.0.0', '1.2', '1.2.0', '1.2.0.0', '1.9', '1.10', '1.10.0', '2.0.0', '10.0.0', '99999.99999.99999.99999', '', '1.', '01.2', 'v1', '1.2.3.4.5', '١.٢', '1.2 '];
out.versions = versions.map(v => ({ input: v, parsed: parseVersion(v) }));
out.compare = versions.flatMap(a => versions.map(b => { const x = parseVersion(a), y = parseVersion(b); return x && y ? { a, b, result: compareVersions(x, y) } : null; })).filter(Boolean);

const base = { platform: 'android', latest: '2.0.0', minSupported: '1.0.0', rolloutPercent: 100 };
out.policies = [
  base, { ...base, platform: 'ios' }, { ...base, recommended: '1.8.0', blocked: ['1.6.0'], nextMin: { version: '1.8.0', after: NOW + D }, minOs: '13', requireVersionHeader: true, notes: { en: ['  A\u0000 ', '', 'B'], ckb: ['x'] } },
  { ...base, minSupported: '2.0.1' }, { ...base, recommended: '2.0.1' }, { ...base, blocked: ['2.0'] }, { ...base, blocked: ['x'] }, { ...base, nextMin: { version: '1.5', after: -1 } },
  { ...base, rolloutPercent: 101 }, { ...base, rolloutPercent: 1.5 }, { ...base, notes: { en: 'x' } }, { ...base, notes: { en: ['x'.repeat(200), '😀'.repeat(141), 'a\u202Eb'] } }, { ...base, notes: { en: ['a\u00A0\u00A0\u2003b', 'a\u2066b\u2069c\u2067d\u2068e', 'a\u200Bb\uFEFFc', 'tab\tand\nnewline', 'e\u0301'] } }, null, [], 'x', { ...base, latest: 'v2' },
].map(p => ({ input: p, parsed: parsePolicy(p, 'android') }));
out.notesPicked = [['ckb', { ckb: ['a'], en: ['b'] }], ['kmr', { ckb: ['a'], en: ['b'] }], ['fr', { ar: ['c'] }], ['en', {}], ['constructor', { en: ['b'] }]].map(([l, n]) => ({ lang: l, notes: n, picked: pickNotes(n as never, l as string) }));

const ids = ['AAAAAAAAAAAAAAAAAAAAAA', 'abcdefghijklmnopqrstuv', '_-_-_-_-_-_-_-_-_-_-_-', '0123456789012345678901', 'Zz9Zz9Zz9Zz9Zz9Zz9Zz9Z'];
out.rollout = ids.flatMap(id => ['1.0.0', '2.0.0', '2.0.1', '10.2'].map(v => ({ id, version: v, bucket: rolloutBucket(id, v) })));
out.inRollout = [...ids, null, '', 'short'].flatMap(id => [0, 1, 37, 50, 99, 100].map(p => ({ id, percent: p, result: inRollout(id, '2.0.0', p) })));

// the decision: a grid of installed versions × policies × situations
const pol = (o: Partial<VersionPolicy> = {}): VersionPolicy => ({ platform: 'android', latest: '2.0.0', recommended: null, minSupported: '1.0.0', blocked: [], nextMin: null, minOs: null, rolloutPercent: 100, requireVersionHeader: false, notes: {}, ...o });
const policies: VersionPolicy[] = [pol(), pol({ recommended: '1.8.0' }), pol({ minSupported: '1.5.0' }), pol({ blocked: ['1.6.0'] }), pol({ nextMin: { version: '1.8.0', after: NOW + D } }),
  pol({ nextMin: { version: '1.8.0', after: NOW } }), pol({ minOs: '13' }), pol({ rolloutPercent: 0 }), pol({ rolloutPercent: 40 }), pol({ platform: 'ios' }), pol({ platform: 'web' })];
const installs = ['0.9', '1.0.0', '1.5.0', '1.6.0', '1.7.9', '1.8.0', '1.9.9', '2.0.0', '3.0', 'x'];
const states: UpdateState[] = [UPDATE_START, { ...UPDATE_START, skippedVersion: '2.0.0' }, { ...UPDATE_START, snoozedVersion: '2.0.0', snoozeUntil: NOW + H }, { ...UPDATE_START, lastSoftAt: NOW - H }];
const cases: unknown[] = [];
for (const policy of policies) for (const version of installs) for (const state of states)
  for (const [store, busy, os] of [['confirmed', false, '14'], ['missing', false, '12'], ['unknown', true, null]] as const) {
    const inst: Installed = { platform: policy.platform === 'web' ? 'web' : policy.platform, version, osVersion: os, installId: ids[0]! };
    cases.push({ inst, policy, state, ctx: { now: NOW, store, busy }, decision: decideUpdate(inst, policy, state, { now: NOW, store, busy }) });
  }
out.decisions = cases;
out.later = [0, 1, 2, 3].flatMap(count => [null, NOW + 30 * D, NOW + 5 * D, NOW + 2 * D, NOW + H, NOW - D].map(deadline => {
  const s: UpdateState = { ...UPDATE_START, snoozedVersion: '2.0.0', snoozeCount: count };
  return { count, deadline, state: afterLater(s, '2.0.0', NOW, deadline) };
}));
const triggers: CheckTrigger[] = ['launch', 'foreground', 'manual', 'api_upgrade_required'];
out.checks = triggers.flatMap(t => [null, NOW - 30 * 60_000, NOW - H, NOW - 5 * H, NOW - 6 * H, NOW + 1].map(last => ({ trigger: t, last, result: shouldCheckPolicy(t, last, NOW) })));
const gatePolicies = [pol({ minSupported: '1.5.0', blocked: ['1.6.0'] }), pol({ minSupported: '1.5.0', requireVersionHeader: true }), pol({ minSupported: '1.5.0', nextMin: { version: '1.8.0', after: NOW } }), pol({ minSupported: '1.9.0', nextMin: { version: '1.8.0', after: NOW } }), pol({ nextMin: { version: '1.8.0', after: NOW + 1 } })];
out.gate = gatePolicies.flatMap(p => ['1.4.9', '1.5.0', '1.6.0', '1.7.0', '1.8.0', '1.9.0', '3.0.0', '', 'x', null].map(v => ({ policy: p, client: v, result: serverGate(v, p, NOW) })));
const ids2 = { appleId: '6740123456', androidPackage: 'com.nibras.app' };
out.storeLinks = (['ios', 'android', 'web'] as Platform[]).flatMap(p => [ids2, { appleId: '123', androidPackage: 'com..x' }, { appleId: '6740123456', androidPackage: 'a.' + 'b'.repeat(150) }].map(i => ({ platform: p, ids: i, result: storeLink(p, i) })));
const plays = [{ immediateAllowed: true, flexibleAllowed: true }, { immediateAllowed: true, flexibleAllowed: false }, { immediateAllowed: false, flexibleAllowed: true }, { immediateAllowed: false, flexibleAllowed: false }];
out.androidFlows = (['none', 'nudge', 'soft', 'force'] as Level[]).flatMap(l => plays.map(p => ({ level: l, play: p, flow: androidFlow(l, p) })));
out.webVersion = [{ build: 120, minBuild: 100 }, { build: 120, minBuild: 121 }, { build: -1, minBuild: 0 }, { build: 1.5, minBuild: 0 }, null, 'x', { build: 5, minBuild: 5 }].map(v => ({ input: v, parsed: parseWebVersion(v) }));
out.web = [100, 109, 110, 119, 120, 130, -1].flatMap(cur => [{ build: 120, minBuild: 110 }, { build: 120, minBuild: 120 }].flatMap(w => [false, true].flatMap(busy => [false, true].flatMap(hidden =>
  [{ snoozedBuild: null, snoozeUntil: 0 }, { snoozedBuild: 120, snoozeUntil: NOW + H }].map(state => ({ current: cur, latest: w, state, ctx: { now: NOW, busy, hidden }, decision: decideWebUpdate(cur, w, state, { now: NOW, busy, hidden }) }))))));
out.webPoll = [null, NOW - 4 * 60_000, NOW - 5 * 60_000, NOW + 1].flatMap(l => [true, false].map(v => ({ last: l, visible: v, result: shouldPollWeb(l, NOW, v) })));
out.chunk = [null, NOW - 299_999, NOW - 300_000, NOW + 1].flatMap(l => [false, true].map(b => ({ last: l, busy: b, result: chunkErrorAction(l, NOW, b) })));
process.stdout.write(JSON.stringify(out, null, 1) + '\n');
