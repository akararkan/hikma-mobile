import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeName, validateNamePart, validateNames, nameSearchKey, normalizeUsername, validateUsername, usernameSkeleton, isReservedUsername,
  latinParts, seededRandom, usernameCandidates, pickAvailable, parseIsoDate, ageOn, checkBirthDate, validatePassword, normalizePassword,
  validateInterests, coldStartMix, STEPS, START, nextStep, canEnter, completeStep, skipStep, blockUnderage, accountExists, progress,
  decideOtpSend, OTP, type FlowState, type OtpContext, type StepId, type Result,
} from './signup.js';

const val = <T>(r: Result<T>): T => { assert.equal(r.ok, true, JSON.stringify(r)); return (r as { value: T }).value; };
const code = <T>(r: Result<T>): string => { assert.equal(r.ok, false, JSON.stringify(r)); return (r as { code: string }).code; };

// ── names ──
test('normalizeName: spaces, control characters, invisible characters, bidi tricks', () => {
  assert.equal(normalizeName('  Aso\u200B   Ka\u202Erim \t'), 'Aso Karim');
  assert.equal(normalizeName('Ali\u00AD\u2066\u2069'), 'Ali');
  assert.equal(normalizeName('ئاســۆ'), 'ئاسۆ');                              // tatweel removed
  assert.equal(normalizeName('\u200C هەڵبژاردن\u200C '), 'هەڵبژاردن');          // ZWNJ trimmed at the edges
  assert.equal(normalizeName('هەڵ\u200C\u200C\u200Cبژاردن'), 'هەڵ\u200Cبژاردن');   // ...but a ZWNJ inside a word stays (once)
  assert.equal(normalizeName('A\nB'), 'A B');
  assert.equal(normalizeName('\u0627\u0653'), '\u0622');                       // NFC composes
});
test('validateNamePart: real names in every script pass', () => {
  for (const n of ['Aso', 'ئاسۆ', 'شێرکۆ', 'محمد', 'Şêrko', "O'Brien", 'Jean-Luc', 'ئاسۆ کەریم', 'نبراس', 'Nibras', 'Ali علي', 'Åsa', 'José María'])
    assert.equal(validateNamePart(n).ok, true, n);
});
test('validateNamePart: refusals and their codes', () => {
  const c = (s: string): string => code(validateNamePart(s));
  assert.equal(c(''), 'empty'); assert.equal(c('   \u200B  '), 'empty');
  assert.equal(c('xy'.repeat(20) + 'z'), 'too_long'); assert.equal(validateNamePart('xy'.repeat(20)).ok, true);
  assert.equal(c('abc1'), 'bad_char'); assert.equal(c('😀'), 'bad_char'); assert.equal(c('a@b'), 'bad_char'); assert.equal(c('Dr.'), 'bad_char'); assert.equal(c('a/b'), 'bad_char'); assert.equal(c('٣٤'), 'bad_char');
  assert.equal(c("'"), 'no_letter'); assert.equal(c('-'), 'no_letter');
  assert.equal(c('-Ali'), 'bad_punctuation'); assert.equal(c('Ali-'), 'bad_punctuation'); assert.equal(c("Ali -Reza"), 'bad_punctuation'); assert.equal(c('a-b-c-d'), 'bad_punctuation');
  assert.equal(validateNamePart('a-b-c').ok, true);                           // two marks are fine, three are not
  assert.equal(c('aaaa'), 'repeated'); assert.equal(validateNamePart('aaa').ok, true);
  assert.equal(c('Аso'), 'mixed_script');                                      // first letter is Cyrillic
  assert.equal(c('Aso\u0627'), 'mixed_script');
});
test('validateNamePart: blocked words are compared after folding', () => {
  const blocked = new Set([nameSearchKey('Official'), nameSearchKey('إدارة')]);
  assert.equal(code(validateNamePart('Official', { blockedWords: blocked })), 'blocked_word');
  assert.equal(code(validateNamePart('Aso OFFICIAL', { blockedWords: blocked })), 'blocked_word');
  assert.equal(code(validateNamePart('ادارة', { blockedWords: blocked })), 'blocked_word');
  assert.equal(validateNamePart('Officially', { blockedWords: blocked }).ok, true);
});
test('validateNames: first required, last optional, full name built, codes name the field', () => {
  assert.deepEqual(val(validateNames(' Aso ', ' Karim ')), { first: 'Aso', last: 'Karim', full: 'Aso Karim' });
  assert.deepEqual(val(validateNames('Aso', null)), { first: 'Aso', last: null, full: 'Aso' });
  assert.deepEqual(val(validateNames('Aso', '  ')), { first: 'Aso', last: null, full: 'Aso' });
  assert.equal(code(validateNames('Aso', '', { requireLast: true })), 'last:empty');
  assert.equal(code(validateNames('', 'Karim')), 'first:empty');
  assert.equal(code(validateNames('Aso', 'K4rim')), 'last:bad_char');
  assert.equal(code(validateNames('A1', 'Karim')), 'first:bad_char');
});
test('nameSearchKey: Arabic and Kurdish letter variants, accents, digits', () => {
  assert.equal(nameSearchKey('کوردستان'), nameSearchKey('كوردستان'));
  assert.equal(nameSearchKey('ئاسۆ'), nameSearchKey('اسو'));
  assert.equal(nameSearchKey('شێرکۆ'), nameSearchKey('شيركو'));
  assert.equal(nameSearchKey('ڕێباز'), nameSearchKey('ريباز'));
  assert.equal(nameSearchKey('عَلِي'), 'علي');
  assert.equal(nameSearchKey('Şêrko'), 'serko'); assert.equal(nameSearchKey('ÉLISE'), 'elise'); assert.equal(nameSearchKey('Łukasz'), 'lukasz'); assert.equal(nameSearchKey('Straße'), 'strasse');
  assert.equal(nameSearchKey('٠٧٥٠'), '0750'); assert.equal(nameSearchKey('۰۷۵۰'), '0750');
  assert.equal(nameSearchKey("O'Brien-Smith"), 'o brien smith');
  assert.equal(nameSearchKey('  a   b '), 'a b');
  assert.equal(nameSearchKey('هەڵ\u200Cبژاردن'), nameSearchKey('هەڵبژاردن'));
  assert.notEqual(nameSearchKey('Aso'), nameSearchKey('Ali'));
});

// ── username ──
test('normalizeUsername', () => {
  assert.equal(normalizeUsername(' @Aso.Karim '), 'aso.karim');
  assert.equal(normalizeUsername('＠ASO'), 'aso');                              // full-width @ folds under NFKC
  assert.equal(normalizeUsername('@@aso'), '@aso');                            // only one leading @ is removed
});
test('validateUsername: good ones', () => {
  for (const u of ['aso.karim', 'aso_k', 'nibras.ahmed', 'nibras_ahmed', 'abc', 'a'.repeat(30), 'a1b2c3d4e5f6', 'x.y.z'])
    assert.equal(validateUsername(u).ok, true, u);
  assert.equal(val(validateUsername('@Aso.Karim')), 'aso.karim');
});
test('validateUsername: refusals and their codes', () => {
  const c = (s: string): string => code(validateUsername(s));
  assert.equal(c('ab'), 'too_short'); assert.equal(c(''), 'too_short');
  assert.equal(c('a'.repeat(31)), 'too_long');
  assert.equal(c('aso karim'), 'bad_char'); assert.equal(c('aso-karim'), 'bad_char'); assert.equal(c('آسو'), 'bad_char'); assert.equal(c('aso٠٧٥'), 'bad_char'); assert.equal(c('aso@x'), 'bad_char');
  assert.equal(c('.aso'), 'bad_edge'); assert.equal(c('aso.'), 'bad_edge'); assert.equal(c('_aso'), 'bad_edge'); assert.equal(c('aso_'), 'bad_edge');
  assert.equal(c('aso..karim'), 'double_dot'); assert.equal(validateUsername('aso._karim').ok, true);
  assert.equal(c('12345'), 'all_digits'); assert.equal(c('1.2.3'), 'all_digits'); assert.equal(c('12_34'), 'all_digits');
  assert.equal(c('aso1234567'), 'too_many_digits'); assert.equal(validateUsername('aso123456').ok, true);
  assert.equal(c('admin'), 'reserved'); assert.equal(c('Admin'), 'reserved'); assert.equal(c('adm1n'), 'reserved'); assert.equal(c('ad.min'), 'reserved'); assert.equal(c('a_d_m_i_n'), 'reserved');
  assert.equal(c('nibras'), 'reserved'); assert.equal(c('n1bras'), 'reserved'); assert.equal(c('nibrasofficial'), 'reserved'); assert.equal(c('support'), 'reserved'); assert.equal(c('suppo.rt'), 'reserved');
  assert.equal(c('rnod'), 'reserved');                                         // "rn" looks like "m": rnod is mod
});
test('validateUsername: the brand name is a real given name, so only exact brand handles are reserved', () => {
  assert.equal(validateUsername('nibras.ahmed').ok, true); assert.equal(validateUsername('nibras2').ok, true); assert.equal(validateUsername('mynibras').ok, true);
});
test('validateUsername: a custom reserved list is honoured, and is the only check run for reserved', () => {
  assert.equal(code(validateUsername('aso', k => k === 'aso')), 'reserved');
  assert.equal(validateUsername('admin', () => false).ok, true);
});
test('usernameSkeleton and isReservedUsername', () => {
  assert.equal(usernameSkeleton('a.d_m1n'), 'admln'); assert.equal(usernameSkeleton('adrnin'), 'admln');
  assert.equal(isReservedUsername('adm1n'), true); assert.equal(isReservedUsername('aso'), false);
});

// ── username suggestions ──
test('latinParts', () => {
  assert.deepEqual(latinParts('Aso'), ['aso']); assert.deepEqual(latinParts('ئاسۆ'), ['aso']); assert.deepEqual(latinParts('شێرکۆ'), ['sherko']);
  assert.deepEqual(latinParts('محمد'), ['mhmd']); assert.deepEqual(latinParts('Şêrko'), ['serko']); assert.deepEqual(latinParts('Ali Kareem'), ['ali', 'kareem']);
  assert.deepEqual(latinParts('ئاسۆ کەریم'), ['aso', 'kerim']); assert.deepEqual(latinParts('Привет'), []); assert.deepEqual(latinParts('Ø'), ['o']); assert.deepEqual(latinParts('Straße'), ['strasse']);
  assert.deepEqual(latinParts("O'Brien"), ['obrien']); assert.deepEqual(latinParts('😀'), []);
});
test('seededRandom repeats and stays in [0,1)', () => {
  const a = seededRandom(7), b = seededRandom(7), c = seededRandom(8);
  const xs = Array.from({ length: 1000 }, a), ys = Array.from({ length: 1000 }, b), zs = Array.from({ length: 5 }, c);
  assert.deepEqual(xs, ys); assert.ok(xs.every(x => x >= 0 && x < 1)); assert.notDeepEqual(xs.slice(0, 5), zs);
  assert.ok(new Set(xs).size > 990);
});
test('usernameCandidates: plain forms first, all valid, unique, deterministic', () => {
  const c = usernameCandidates('Aso', 'Karim', seededRandom(1), 12);
  assert.deepEqual(c.slice(0, 6), ['aso.karim', 'asokarim', 'aso_karim', 'a.karim', 'karim.aso', 'aso']);
  assert.equal(c.length, 12); assert.equal(new Set(c).size, 12);
  assert.ok(c.every(x => validateUsername(x).ok));
  assert.ok(c.slice(6).every(x => /^[a-z._]+[1-9]\d{1,2}$/u.test(x)));
  assert.deepEqual(c, usernameCandidates('Aso', 'Karim', seededRandom(1), 12));
  assert.notDeepEqual(c, usernameCandidates('Aso', 'Karim', seededRandom(2), 12));
});
test('usernameCandidates: Kurdish script, first name only, nothing usable, long names', () => {
  assert.deepEqual(usernameCandidates('ئاسۆ', 'کەریم', seededRandom(1), 6), ['aso.kerim', 'asokerim', 'aso_kerim', 'a.kerim', 'kerim.aso', 'aso']);
  const one = usernameCandidates('Aso', null, seededRandom(1), 5); assert.equal(one[0], 'aso'); assert.ok(one.every(x => x.startsWith('aso')));
  const none = usernameCandidates('😀', null, seededRandom(1), 4); assert.equal(none[0], 'user10'); assert.ok(none.every(x => validateUsername(x).ok));
  const long = usernameCandidates('a'.repeat(28), 'b'.repeat(28), seededRandom(3), 20); assert.ok(long.every(x => x.length <= 30 && validateUsername(x).ok));
  const reservedFirst = usernameCandidates('Admin', null, seededRandom(1), 5); assert.ok(!reservedFirst.includes('admin')); assert.ok(reservedFirst.every(x => validateUsername(x).ok));
});
test('pickAvailable keeps order, drops taken, caps', () => {
  const c = ['a1', 'b2', 'c3', 'd4', 'e5'];
  assert.deepEqual(pickAvailable(c, new Set(['b2']), 3), ['a1', 'c3', 'd4']);
  assert.deepEqual(pickAvailable(c, new Set(c), 3), []);
  assert.equal(pickAvailable(c, new Set()).length, 5);
});

// ── birthday ──
test('parseIsoDate is strict and knows leap years', () => {
  assert.deepEqual(parseIsoDate('2024-02-29'), { y: 2024, m: 2, d: 29 });
  for (const bad of ['2023-02-29', '1900-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '2026-4-1', '26-04-01', '', '2026-01-00', '2026/01/01']) assert.equal(parseIsoDate(bad), null, bad);
  assert.notEqual(parseIsoDate('2000-02-29'), null);
});
test('ageOn: the day before and the day of a birthday, and 29 February', () => {
  assert.equal(ageOn('2013-12-29', '2026-12-28'), 12); assert.equal(ageOn('2013-12-29', '2026-12-29'), 13);
  assert.equal(ageOn('2000-02-29', '2026-02-28'), 25); assert.equal(ageOn('2000-02-29', '2026-03-01'), 26); assert.equal(ageOn('2000-02-29', '2028-02-29'), 28);
  assert.equal(ageOn('2026-12-29', '2026-12-29'), 0); assert.equal(ageOn('2027-01-01', '2026-12-29'), -1);
  assert.equal(ageOn('nope', '2026-12-29'), null);
});
test('checkBirthDate: gate at 13, adult at 18', () => {
  const T = '2026-12-29';
  assert.deepEqual(val(checkBirthDate('2013-12-29', T)), { age: 13, ageGroup: 'minor' });
  assert.equal(code(checkBirthDate('2013-12-30', T)), 'too_young');
  assert.deepEqual(val(checkBirthDate('2008-12-30', T)), { age: 17, ageGroup: 'minor' });
  assert.deepEqual(val(checkBirthDate('2008-12-29', T)), { age: 18, ageGroup: 'adult' });
  assert.equal(code(checkBirthDate('2026-12-30', T)), 'future'); assert.equal(code(checkBirthDate('2027-01-01', T)), 'future');           // even tomorrow is in the future
  assert.equal(code(checkBirthDate('2030-01-01', T)), 'future'); assert.equal(code(checkBirthDate('1890-01-01', T)), 'too_old'); assert.equal(code(checkBirthDate('2023-02-30', T)), 'invalid_date');
  assert.equal(val(checkBirthDate('1906-12-29', T)).age, 120); assert.equal(code(checkBirthDate('1905-12-29', T)), 'too_old');
  assert.equal(code(checkBirthDate('2012-12-29', T, { min: 15 })), 'too_young'); assert.equal(val(checkBirthDate('2012-12-29', T)).age, 14);
});

// ── password ──
test('validatePassword', () => {
  const common = new Set(['password1', '12345678', 'qwertyui']);
  const ctx = { username: 'aso.karim', phoneDigits: '+9647501234567', names: ['Aso', 'Karim'], common };
  assert.equal(code(validatePassword('short', ctx)), 'too_short'); assert.equal(code(validatePassword('x'.repeat(129), ctx)), 'too_long'); assert.equal(validatePassword('ab'.repeat(64)).ok, true); assert.equal(code(validatePassword('ab'.repeat(64) + 'c')), 'too_long');
  assert.equal(code(validatePassword('Password1', ctx)), 'common'); assert.equal(code(validatePassword('12345678', ctx)), 'common');
  assert.equal(code(validatePassword('aaaaaaaaaa', ctx)), 'repeated');
  assert.equal(code(validatePassword('my-aso.karim-pass', ctx)), 'contains_identity'); assert.equal(code(validatePassword('KARIM2026!!', ctx)), 'contains_identity');
  assert.equal(code(validatePassword('x1234567-hello', { phoneDigits: '07501234567' })), 'contains_identity');
  assert.equal(validatePassword('correct horse battery staple', ctx).ok, true);
  assert.equal(validatePassword('کوردستانی جوان', ctx).ok, true);
  assert.equal(validatePassword('Aso-is-ok', { names: ['Aso'] }).ok, true);          // names shorter than 4 letters are not checked
  assert.equal(normalizePassword('ＡＢＣ１２３'), 'ABC123');
  assert.equal(code(validatePassword('１２３４５６７８', { common })), 'common');       // full-width digits fold to the common one
});

// ── interests ──
const CATALOG = new Set(['music', 'sports', 'food', 'tech', 'travel', 'art', 'news', 'comedy', 'books', 'cars', 'kids', 'faith']);
test('validateInterests', () => {
  const r = val(validateInterests(['music', 'food', 'tech', 'music'], ['news'], CATALOG));
  assert.deepEqual(r, { selected: ['music', 'food', 'tech'], lessOf: ['news'] });
  assert.equal(code(validateInterests(['music', 'food'], [], CATALOG)), 'too_few');
  assert.equal(val(validateInterests(['music', 'food', 'music'].concat('tech'), [], CATALOG)).selected.length, 3);
  assert.equal(code(validateInterests(['music', 'food', 'nope'], [], CATALOG)), 'unknown_topic');
  assert.equal(code(validateInterests(['music', 'food', 'tech'], ['nope'], CATALOG)), 'unknown_topic');
  assert.equal(code(validateInterests(['music', 'food', 'tech'], ['tech'], CATALOG)), 'conflict');
  assert.equal(code(validateInterests([...CATALOG].slice(0, 11), [], CATALOG)), 'too_many');
  assert.equal(validateInterests([...CATALOG].slice(0, 10), [], CATALOG).ok, true);
  assert.equal(code(validateInterests(['music', 'food', 'tech'], [...CATALOG].slice(4, 12), CATALOG, { min: 3, max: 10, maxLess: 7 })), 'too_many_less');
  assert.equal(validateInterests(['music', 'food', 'tech'], [], CATALOG, { min: 3, max: 10, maxLess: 10 }).ok, true);
});
test('coldStartMix: adds up to 1, never negative, shifts from picked topics to learned behaviour', () => {
  const parts = (m: ReturnType<typeof coldStartMix>): number[] => [m.declared, m.learned, m.following, m.popular, m.explore];
  for (const sig of [0, 1, 10, 30, 59, 60, 61, 500, NaN, -5, Infinity]) for (const hi of [true, false]) for (const f of [0, 3]) {
    const m = coldStartMix(sig, hi, f); const p = parts(m);
    assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-9, `sum ${sig} ${hi} ${f}`); assert.ok(p.every(x => x >= 0 && Number.isFinite(x)));
  }
  const none = coldStartMix(0, false, 0);                                                                // nothing picked, nothing learned, no follows: popular + a little variety, in exact shares
  assert.ok(Math.abs(none.popular - 0.875) < 1e-9 && Math.abs(none.explore - 0.125) < 1e-9 && none.declared === 0 && none.learned === 0 && none.following === 0);
  const picked = coldStartMix(0, true, 0);
  assert.ok(Math.abs(picked.declared - 0.5) < 1e-9 && Math.abs(picked.popular - 0.375) < 1e-9 && Math.abs(picked.explore - 0.125) < 1e-9);
  const learnedFully = coldStartMix(60, true, 0);
  assert.ok(Math.abs(learnedFully.learned - 0.5 / 0.65) < 1e-9 && Math.abs(learnedFully.popular - 0.05 / 0.65) < 1e-9);
  assert.equal(coldStartMix(0, false, 3).declared, 0); assert.equal(coldStartMix(0, true, 0).following, 0); assert.equal(coldStartMix(0, true, 0).learned, 0);
  assert.ok(coldStartMix(0, false, 0).popular > coldStartMix(0, true, 0).popular);                      // no topics picked → more popular content
  let prevL = -1, prevD = 2;
  for (const sig of [0, 5, 15, 30, 45, 60, 90]) { const m = coldStartMix(sig, true, 2); assert.ok(m.learned >= prevL - 1e-12); assert.ok(m.declared <= prevD + 1e-12); prevL = m.learned; prevD = m.declared; }
  assert.ok(coldStartMix(60, true, 2).learned > coldStartMix(60, true, 2).declared);
  assert.deepEqual(coldStartMix(60, true, 2), coldStartMix(6000, true, 2));                              // learning share stops growing at 60 signals
  assert.ok(coldStartMix(60, true, 2).explore > 0.05);                                                   // some variety is always kept
  assert.deepEqual(coldStartMix(NaN, true, 0), coldStartMix(0, true, 0));
});

// ── signup steps ──
const run = (steps: StepId[], s: FlowState = START): FlowState => steps.reduce((st, id) => val(completeStep(st, id)), s);
const IDENTITY: StepId[] = ['phone', 'otp', 'name', 'birthday', 'username', 'secure'];
test('steps: order, first step, nothing can be jumped', () => {
  assert.deepEqual(STEPS.map(s => s.id), ['phone', 'otp', 'name', 'birthday', 'username', 'secure', 'interests', 'avatar', 'contacts', 'follow', 'notifications']);
  assert.equal(nextStep(START), 'phone');
  assert.equal(canEnter(START, 'phone'), true); assert.equal(canEnter(START, 'otp'), false); assert.equal(canEnter(START, 'secure'), false); assert.equal(canEnter(START, 'interests'), false);
  assert.equal(code(completeStep(START, 'username')), 'not_allowed');
  assert.equal(nextStep(run(['phone', 'otp'])), 'name');
});
test('steps: account exists only after "secure"; personalising steps are skippable, identity steps are not', () => {
  const s = run(IDENTITY.slice(0, 5));
  assert.equal(accountExists(s), false); assert.equal(canEnter(s, 'interests'), false);
  const t = val(completeStep(s, 'secure'));
  assert.equal(accountExists(t), true); assert.equal(canEnter(t, 'interests'), true); assert.equal(nextStep(t), 'interests');
  for (const id of IDENTITY) assert.equal(code(skipStep(START, id)), 'required', id);
  assert.equal(val(skipStep(t, 'follow')).skipped.includes('follow'), true); assert.equal(code(skipStep(START, 'follow')), 'not_allowed');
  assert.equal(val(skipStep(t, 'interests')).skipped[0], 'interests'); assert.equal(nextStep(val(skipStep(t, 'interests'))), 'avatar');
});
test('steps: you cannot skip a personalising step before the account exists, or go back into identity steps after it', () => {
  assert.equal(code(skipStep(START, 'interests')), 'not_allowed');
  const t = run(IDENTITY);
  for (const id of IDENTITY) assert.equal(canEnter(t, id), false, id);
  assert.equal(code(completeStep(t, 'name')), 'not_allowed');
  assert.equal(canEnter(t, 'interests'), true);
  const u = val(completeStep(t, 'interests')); assert.equal(canEnter(u, 'interests'), true);        // editing interests later is fine
});
test('steps: finishing, progress, completing a skipped step, repeat completion', () => {
  let s = run(IDENTITY);
  assert.deepEqual(progress(s), { done: 6, total: 11, percent: 55 });
  s = val(skipStep(s, 'interests')); s = val(completeStep(s, 'avatar')); s = val(skipStep(s, 'contacts')); s = val(skipStep(s, 'follow'));
  assert.equal(nextStep(s), 'notifications'); s = val(skipStep(s, 'notifications'));
  assert.equal(nextStep(s), 'finished'); assert.deepEqual(progress(s), { done: 11, total: 11, percent: 100 });
  const back = val(completeStep(s, 'interests')); assert.equal(back.skipped.includes('interests'), false); assert.equal(back.done.includes('interests'), true);
  assert.equal(val(completeStep(back, 'interests')).done.filter(x => x === 'interests').length, 1);
  assert.equal(run(['phone', 'phone']).done.length, 1);
});
test('steps: underage blocks everything, immediately and for good', () => {
  const s = blockUnderage(run(['phone', 'otp', 'name']));
  assert.equal(nextStep(s), 'blocked'); assert.equal(canEnter(s, 'birthday'), false); assert.equal(canEnter(s, 'phone'), false);
  assert.equal(code(completeStep(s, 'birthday')), 'not_allowed'); assert.equal(code(skipStep(s, 'interests')), 'not_allowed');
  assert.equal(code(skipStep(START, 'nope' as StepId)), 'unknown_step'); assert.equal(canEnter(START, 'nope' as StepId), false);
});

// ── OTP limits ──
const NOW = 1_800_000_000_000;
const ctx = (o: Partial<OtpContext> = {}): OtpContext => ({
  nowMs: NOW, sendsToNumberLastHour: 0, sendsToNumberLast24h: 0, sendsFromIpLastHour: 0, sendsFromDeviceLast24h: 0, lastSendToNumberMs: null, sendsToNumberInSession: 0,
  failedVerifiesLastHour: 0, lockedUntilMs: null, countryAllowed: true, countryDailyBudgetLeft: 100, ...o,
});
test('decideOtpSend: normal, then each limit with its reason', () => {
  assert.deepEqual(decideOtpSend(ctx()), { allow: true });
  assert.deepEqual(decideOtpSend(ctx({ countryAllowed: false })), { allow: false, why: 'country' });
  assert.deepEqual(decideOtpSend(ctx({ sendsToNumberLastHour: 2 })), { allow: true }); assert.deepEqual(decideOtpSend(ctx({ sendsToNumberLastHour: 3 })), { allow: false, why: 'number_hour' });
  assert.deepEqual(decideOtpSend(ctx({ sendsToNumberLast24h: 9 })), { allow: true }); assert.deepEqual(decideOtpSend(ctx({ sendsToNumberLast24h: 10 })), { allow: false, why: 'number_day' });
  assert.deepEqual(decideOtpSend(ctx({ sendsFromIpLastHour: 9 })), { allow: true }); assert.deepEqual(decideOtpSend(ctx({ sendsFromIpLastHour: 10 })), { allow: false, why: 'ip' });
  assert.deepEqual(decideOtpSend(ctx({ sendsFromDeviceLast24h: 4 })), { allow: true }); assert.deepEqual(decideOtpSend(ctx({ sendsFromDeviceLast24h: 5 })), { allow: false, why: 'device' });
  assert.deepEqual(decideOtpSend(ctx({ countryDailyBudgetLeft: 1 })), { allow: true }); assert.deepEqual(decideOtpSend(ctx({ countryDailyBudgetLeft: 0 })), { allow: false, why: 'country_budget' });
});
test('decideOtpSend: resend delay grows and is exact at the edge', () => {
  const at = (n: number, ago: number): ReturnType<typeof decideOtpSend> => decideOtpSend(ctx({ sendsToNumberInSession: n, lastSendToNumberMs: NOW - ago }));
  assert.deepEqual(at(1, 29_999), { allow: false, why: 'too_soon', retryAfterMs: 1 }); assert.deepEqual(at(1, 30_000), { allow: true });
  assert.deepEqual(at(2, 59_000), { allow: false, why: 'too_soon', retryAfterMs: 1000 }); assert.deepEqual(at(2, 60_000), { allow: true });
  assert.deepEqual(at(3, 100_000), { allow: false, why: 'too_soon', retryAfterMs: 20_000 }); assert.deepEqual(at(3, 120_000), { allow: true });
  assert.deepEqual(at(4, 299_000), { allow: false, why: 'too_soon', retryAfterMs: 1000 });
  assert.deepEqual(at(9, 299_000), { allow: false, why: 'too_soon', retryAfterMs: 1000 });                  // the last delay repeats
  assert.deepEqual(at(9, 300_000), { allow: true });
  assert.deepEqual(decideOtpSend(ctx({ sendsToNumberInSession: 0, lastSendToNumberMs: NOW - 1 })), { allow: true });
});
test('decideOtpSend: lock after failures and while locked; order of reasons', () => {
  assert.deepEqual(decideOtpSend(ctx({ failedVerifiesLastHour: 9 })), { allow: true });
  assert.deepEqual(decideOtpSend(ctx({ failedVerifiesLastHour: 10 })), { allow: false, why: 'locked', retryAfterMs: OTP.lockMs });
  assert.deepEqual(decideOtpSend(ctx({ lockedUntilMs: NOW + 5000 })), { allow: false, why: 'locked', retryAfterMs: 5000 });
  assert.deepEqual(decideOtpSend(ctx({ lockedUntilMs: NOW })), { allow: true });
  assert.equal((decideOtpSend(ctx({ countryAllowed: false, lockedUntilMs: NOW + 5000 })) as { why: string }).why, 'country');
  assert.equal((decideOtpSend(ctx({ lockedUntilMs: NOW + 5000, sendsToNumberLastHour: 9 })) as { why: string }).why, 'locked');
  assert.equal((decideOtpSend(ctx({ sendsToNumberInSession: 1, lastSendToNumberMs: NOW - 1, sendsToNumberLastHour: 9 })) as { why: string }).why, 'too_soon');
  assert.equal((decideOtpSend(ctx({ sendsToNumberLastHour: 9, sendsToNumberLast24h: 99, sendsFromIpLastHour: 99 })) as { why: string }).why, 'number_hour');
  assert.equal((decideOtpSend(ctx({ sendsToNumberLast24h: 99, sendsFromIpLastHour: 99 })) as { why: string }).why, 'number_day');
  assert.equal((decideOtpSend(ctx({ sendsFromIpLastHour: 99, sendsFromDeviceLast24h: 99 })) as { why: string }).why, 'ip');
});
