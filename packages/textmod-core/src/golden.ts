// golden.ts — prints golden.json: the answers the Spring Boot port (and any other port) must reproduce exactly.
// Run: node out/golden.js > golden.json
// Only harmless placeholder words are used. The file is plain ASCII (every other character is written as \uXXXX), so hidden characters are visible in review.
import {
  prepareText, chunkText, combineChunks, detectLanguage, normalizeForMatch, prepareLexicon, matchLexicon, validateThresholds, decideText, evaluate, calibrate,
  SURFACES, LANGS, DEFAULT_THRESHOLDS, DEFAULT_CONFIG,
  type LexEntry, type LexHit, type TextSignals, type TextContext, type Guard, type GuardCategory, type Lang,
} from './textmod.js';

const out: Record<string, unknown> = {};
const rng = (seed: number) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

// ── text preparation and chunks ──
const texts: unknown[] = [5, null, '', ' \u200B \t\n ', 'a\u200Bb\u202Ec\u2066d\uFEFFe\u00ADf', 'a\u00A0\u00A0 b\u3000c\td', 'a\r\nb\rc\u2028d\u0085e', 'a\n\n\n\nb \n c', 'x\u0000y\u0007z\u007Fw\u000Bv\u0085',
  'e\u0301', 'a'.repeat(6000), 'a'.repeat(6001), '\u{1F600}'.repeat(6000), '\u{1F600}'.repeat(6001), '  hello  world  ', '\u0645\u0631\u062D\u0628\u0627\u200F \u0628\u0627\u0644\u0639\u0627\u0644\u0645'];
out.prepare = texts.map(t => { const r = prepareText(t); return { input: typeof t === 'string' && t.length > 40 ? { repeat: Array.from(t)[0], times: Array.from(t).length } : t, result: r }; });
const longs = ['a'.repeat(2500), ('word '.repeat(300)).trim(), 'x'.repeat(700) + '. ' + 'y'.repeat(700), 'x'.repeat(700) + '\u060C' + 'y'.repeat(700), ('a'.repeat(600) + ' ').repeat(9) + 'z'.repeat(500),
  '\u{1F600}'.repeat(1500), 'a'.repeat(999) + ' ' + 'b'.repeat(999), 'a'.repeat(1000), 'a'.repeat(1001), 'a b', ''];
out.chunks = longs.map(t => ({ input: t.length > 40 ? { sample: t.slice(0, 12), codePoints: Array.from(t).length, hash: t.length } : t, input_full: t.length > 40 ? undefined : t, lengths: chunkText(t).map(c => Array.from(c).length), pieces: chunkText(t).map(c => c.length > 40 ? c.slice(0, 5) + '..' + c.slice(-5) : c) }));
out.chunkInputs = longs.map(t => t.length > 40 ? { kind: 'generated', text: t } : { kind: 'literal', text: t });
out.combine = [[0.2, 0.9, 0.5], [0.2, null, 0.5], [null, null], [], [NaN, 1.5, -0.1, 0], [0, 1], ['x', 0.3]].map(s => ({ input: s, result: combineChunks(s as never) }));

// ── language and skeleton ──
const langTexts = ['You are very kind to me and the others', 'hello there friend', '\u0645\u0631\u062D\u0628\u0627 \u0643\u064A\u0641 \u062D\u0627\u0644\u0643', '\u0645\u0631\u062D\u0628\u0627 \u0628\u0627\u0644\u0639\u0627\u0644\u0645',
  '\u0626\u06D5\u0645\u0695\u06C6 \u0647\u06D5\u0648\u0627 \u0632\u06C6\u0631 \u062E\u06C6\u0634\u06D5', '\u0626\u06D5\u0645\u0695\u06C6 \u0647\u06D5\u0648\u0627', 'Ez \u00EEro ba\u015F im \u00FB tu \u00E7awa y\u00EE', 'ez tu ew em', 'Bug\u00FCn hava \u00E7ok g\u00FCzel \u011F',
  '\u041F\u0440\u0438\u0432\u0435\u0442 \u043C\u0438\u0440 \u0432\u0441\u0435\u043C', '\u0686\u0637\u0648\u0631 \u0647\u0633\u062A\u06CC', 'ab', '', '123 !!! ???', '\u0626\u06D5\u0645\u0695\u06C6 \u0647\u06D5\u0648\u0627 \u062E\u06C6\u0634\u06D5 but you are late',
  'hello there friend and more words', '\u3053\u3093\u306B\u3061\u306F\u4E16\u754C', 'the and is you are'];
out.language = langTexts.map(t => ({ input: t, result: detectLanguage(t) }));
const skel = ['\u0643\u062A\u0627\u0628', '\u06A9\u062A\u0627\u0628', '\u0633\u064A\u0628', '\u0633\u0649\u0628', '\u0633\u06CE\u0628', '\u062E\u06C6\u0634', '\u062E\u0624\u0634', '\u0647\u06D5\u0648\u0627', '\u062C\u0645\u064A\u0644\u0629', '\u0695\u06C6\u0698', '\u06B5\u0627', '\u0643\u0640\u0640\u062A\u0627\u0628', '\u0643\u064E\u062A\u064E\u0627\u0628\u064C',
  '\u0623\u062D\u0645\u062F', '\u0625\u0628\u0631', '\u0622\u0645', '\u0661\u0662\u0663', '\u06F4\u06F5', '\u015E\u00EAr \u00EE\u00FB', '\u00C7AWA', '\uFEFB', 'b4d', 'b@d', 'ca$h', 't3st', 'h0t 1t', 'baaaad', 'BAAD', 'good', 'b a d', 'b aa d', 'q ww e rr', 'b 4 d', 'b.a.d.x', 'b-a-d', 'a b', 'the b a d one',
  '100', '1000', '1 2 3', 'hello, world!! (again)', '@name said hi', '', '!!! ???', 'mp3', 'a\u200Bb', '\u0130stanbul', 'ALPH\u00C0', '-\u0629 -\u{1F600}\u06D5\u06D5@\u015F-A\u06D53 \uFEFBa\u064B\u015F\uFEFBa', 'x@y', 'a@b c$d', '\u0627\u0644\u0633\u0644\u0627\u0645 \u0639\u0644\u064A\u0643\u0645'];
out.skeleton = skel.map(t => ({ input: t, result: normalizeForMatch(t) }));

// ── word list ──
const E = (term: string, category: LexEntry['category'], severity: LexEntry['severity'], lang: LexEntry['lang'] = 'any', match: LexEntry['match'] = 'word'): LexEntry => ({ term, category, severity, lang, match });
const lexEntries: LexEntry[] = [E('alpha', 'profanity', 1), E('delt', 'hate', 2, 'any', 'prefix'), E('beta gamma', 'harassment', 2, 'any', 'phrase'), E('kurdonly', 'harassment', 2, 'ckb'), E('arabonly', 'harassment', 2, 'ar'), E('engonly', 'sexual', 1, 'en'),
  E('\u0633\u06CC\u0628', 'profanity', 1, 'ckb'), E('\u06A9\u0648\u0632', 'profanity', 2, 'ar'), E('omega', 'threat', 3), E('sigma', 'self_harm', 2), E('tau', 'minor_sexual', 3, 'en')];
out.lexiconEntries = lexEntries;
const lex = prepareLexicon(lexEntries); if (!lex.ok) throw new Error('lexicon');
const lexBad: LexEntry[][] = [[E('x', 'profanity', 1)], [E('ab', 'profanity', 1, 'any', 'prefix')], [E('two words', 'profanity', 1)], [E('single', 'profanity', 1, 'any', 'phrase')], [E('alpha', 'profanity', 1), E('alpha', 'hate', 1)],
  [E('alpha', 'profanity', 1), E('alpha', 'profanity', 3)], [E('alpha', 'hate', 1, 'ckb'), E('alpha', 'hate', 1, 'ar')], [E('\u0643\u062A\u0627\u0628', 'profanity', 1), E('\u06A9\u062A\u0627\u0628', 'profanity', 2)], [E('!!!', 'profanity', 1)]];
out.lexiconChecks = lexBad.map(e => { const r = prepareLexicon(e); return { entries: e, ok: r.ok, code: r.ok ? null : r.code, size: r.ok ? r.value.size : null }; });
const matchTexts = ['this is alpha', 'alphas are here', 'xalpha', 'deltas', 'delt', 'de', 'xdelt', 'beta gamma', 'see beta gamma now', 'beta  GAMMA!', 'beta omega gamma', 'betas gamma', 'kurdonly engonly arabonly', 'alpha alpha ALPHA', 'alpha delt beta gamma',
  '4lpha', 'a l p h a', 'alphaaa', 'ALPH\u00C0', '\u0633\u064A\u0628', '\u0633\u0640\u064A\u0628', '\u0643\u0648\u0632', 'omega', 'sigma', 'tau', 'nothing here'];
const langSets: Lang[][] = [['en'], ['ckb'], ['ar'], ['ckb', 'en'], ['unknown'], ['kmr']];
out.lexiconMatches = matchTexts.flatMap(t => langSets.map(l => ({ text: t, langs: l, hits: matchLexicon(normalizeForMatch(t).tokens, lex.value, l) })));

// ── thresholds ──
out.thresholds = { defaults: DEFAULT_THRESHOLDS, valid: validateThresholds(DEFAULT_THRESHOLDS).ok, config: DEFAULT_CONFIG };
const tClone = () => JSON.parse(JSON.stringify(DEFAULT_THRESHOLDS));
const tBad: unknown[] = []; let x = tClone(); x.public.strong.limit = 0.5; tBad.push(x); x = tClone(); x.public.strong.hold = 0.8; tBad.push(x); x = tClone(); x.public.strong.block = 1.2; tBad.push(x); x = tClone(); x.public.strong.nudge = 0; tBad.push(x);
x = tClone(); x.public.strong.block = 1; tBad.push(x); x = tClone(); delete x.private; tBad.push(x); x = tClone(); x.public.strong.nudge = 'a'; tBad.push(x);
out.thresholdChecks = tBad.map(t => ({ ok: validateThresholds(t as never).ok, code: (() => { const r = validateThresholds(t as never); return r.ok ? null : r.code; })() }));

// ── the decision: edge cases and a seeded sample ──
const hit = (category: LexHit['category'], severity: 1 | 2 | 3): LexHit => ({ term: 'placeholder', category, severity });
const guards: (Guard | null)[] = [null, { verdict: 'safe', categories: [] }, { verdict: 'controversial', categories: [] }, { verdict: 'unsafe', categories: [] }, { verdict: 'unsafe', categories: ['other'] }, { verdict: 'unsafe', categories: ['violence'] }, { verdict: 'unsafe', categories: ['hate'] },
  { verdict: 'unsafe', categories: ['harassment'] }, { verdict: 'unsafe', categories: ['sexual'] }, { verdict: 'unsafe', categories: ['self_harm'] }, { verdict: 'unsafe', categories: ['self_harm', 'violence'] }, { verdict: 'unsafe', categories: ['minor_sexual'] }, { verdict: 'controversial', categories: ['minor_sexual'] }];
const lexSets: LexHit[][] = [[], [hit('profanity', 1)], [hit('profanity', 3)], [hit('harassment', 2)], [hit('harassment', 3)], [hit('hate', 1)], [hit('hate', 2)], [hit('hate', 3)], [hit('threat', 1)], [hit('threat', 2)], [hit('threat', 3)], [hit('sexual', 2)],
  [hit('self_harm', 2)], [hit('minor_sexual', 1)], [hit('profanity', 1), hit('hate', 3)], [hit('self_harm', 3), hit('threat', 2)]];
const scores: (number | null)[] = [null, 0, 0.1, 0.3, 0.49, 0.5, 0.59, 0.6, 0.69, 0.7, 0.74, 0.75, 0.79, 0.8, 0.84, 0.85, 0.89, 0.9, 0.91, 0.92, 0.94, 0.95, 0.96, 0.97, 0.98, 0.99, 1];
const ctxs: TextContext[] = [{ targeted: false, strikes: 0 }, { targeted: true, strikes: 0 }, { targeted: false, strikes: 3 }, { targeted: true, strikes: 5 }, { targeted: false, strikes: 2 }];
const decisions: unknown[] = [];
const r = rng(2026);
const pick = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)]!;
// every surface × every language at every score, plain
for (const surface of SURFACES) for (const lang of LANGS) for (const score of scores) { const s: TextSignals = { surface, lang, score, lexicon: [], guard: null }; decisions.push({ sig: s, ctx: ctxs[0], decision: decideText(s, ctxs[0]!) }); }
// every lexicon set × surface on English, no score
for (const lexicon of lexSets) for (const surface of SURFACES) for (const c of ctxs) { const s: TextSignals = { surface, lang: 'en', score: 0.1, lexicon, guard: null }; decisions.push({ sig: s, ctx: c, decision: decideText(s, c) }); }
// every guard × a few scores × language × profile surface
for (const guard of guards) for (const score of [null, 0.1, 0.65, 0.85, 0.95, 0.99]) for (const lang of LANGS) for (const surface of ['username', 'comment', 'chat', 'search'] as const) { const s: TextSignals = { surface, lang, score, lexicon: [], guard }; decisions.push({ sig: s, ctx: ctxs[0], decision: decideText(s, ctxs[0]!) }); }
// seeded random mixtures
for (let i = 0; i < 1500; i++) { const s: TextSignals = { surface: pick(SURFACES), lang: pick(LANGS), score: pick(scores), lexicon: pick(lexSets), guard: pick(guards) }; const c = pick(ctxs); decisions.push({ sig: s, ctx: c, decision: decideText(s, c) }); }
// other settings
const off = { ...DEFAULT_CONFIG, guardAllUncovered: false }, strictFrom = { ...DEFAULT_CONFIG, guardFrom: 0.9 };
for (const lang of ['ckb', 'unknown'] as const) for (const score of [null, 0.1, 0.49, 0.5, 0.89, 0.9, 0.99]) for (const lexicon of [[], [hit('profanity', 1)]]) for (const [name, cfg] of [['guardAllUncovered_off', off], ['guardFrom_09', strictFrom]] as const) {
  const s: TextSignals = { surface: 'comment', lang, score, lexicon, guard: null }; decisions.push({ cfg: name, sig: s, ctx: ctxs[0], decision: decideText(s, ctxs[0]!, cfg) });
}
const invalid: [unknown, unknown][] = [[{ surface: 'post', lang: 'en', score: 0.9, lexicon: [], guard: null }, ctxs[0]], [{ surface: 'comment', lang: 'fr', score: 0.9, lexicon: [], guard: null }, ctxs[0]], [{ surface: 'comment', lang: 'en', score: 0.9, lexicon: [], guard: null }, { targeted: false, strikes: -1 }],
  [{ surface: 'comment', lang: 'en', score: 0.9, lexicon: [], guard: null }, { targeted: false, strikes: 1.5 }], [{ surface: 'comment', lang: 'en', score: 1.5, lexicon: [], guard: null }, ctxs[0]], [{ surface: 'comment', lang: 'en', score: -0.1, lexicon: [], guard: null }, ctxs[0]]];
for (const [s, c] of invalid) decisions.push({ sig: s, ctx: c, decision: decideText(s as TextSignals, c as TextContext) });
out.decisions = decisions;
void (null as unknown as GuardCategory);

// ── measuring ──
const samples = [{ score: 0.9, toxic: true }, { score: 0.8, toxic: true }, { score: 0.7, toxic: false }, { score: 0.4, toxic: true }, { score: 0.2, toxic: false }, { score: 0.1, toxic: false }];
out.evaluate = [0, 0.1, 0.4, 0.7, 0.8, 0.9, 1].map(t => ({ threshold: t, result: evaluate(samples, t) }));
const cal = [0.95, 0.9, 0.85, 0.8, 0.7, 0.6, 0.5, 0.4].map((score, i) => ({ score, toxic: [true, true, true, false, true, false, true, false][i]! }));
out.calibrate = [[0.8, 1], [1, 1], [0.5, 1], [0.8, 4], [0.8, 5], [1, 4], [0, 1], [1.1, 1], [0.9, 0], [0.9, 1.5]].map(([p, m]) => ({ target: p, minPositives: m, result: calibrate(cal, p!, m!) }));
out.calibrateInput = cal;

// one line per record keeps the file small and makes a difference easy to read
const enc = (v: unknown) => JSON.stringify(v, (_k, val) => (typeof val === 'number' && !Number.isFinite(val) ? String(val) : val));
const lines = Object.entries(out).map(([k, v]) => Array.isArray(v) ? `${JSON.stringify(k)}: [\n${v.map(x => '  ' + enc(x)).join(',\n')}\n]` : `${JSON.stringify(k)}: ${enc(v)}`);
const json = '{\n' + lines.join(',\n') + '\n}';
process.stdout.write(json.replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) + '\n');
