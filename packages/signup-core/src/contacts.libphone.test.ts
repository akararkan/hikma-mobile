// Proves the libphonenumber-backed parser (libphoneParser.ts) gives the numbers the rules expect for Iraqi formats, with BOTH metadata sets the app could ship
// ("mobile" is what it ships; "max" is the brief's reference). The first three tests are the brief's contacts.libphone.test.ts; the rest check the adapter
// and replay phone-vectors.json (the built-in parser's vectors) through the library. If the library cannot be loaded the tests are skipped, not failed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareUpload, type NumberParser } from './contacts.js';
import { libphoneNumberParser, type LibphoneModule } from './libphoneParser.js';
import { parseNumber as builtin } from './phoneParser.js';

const load = async (name: string): Promise<LibphoneModule | null> => { try { return (await import(name)) as LibphoneModule; } catch { return null; } };
const sets: { name: string; lib: LibphoneModule | null }[] = [
  { name: 'mobile', lib: await load('libphonenumber-js/mobile') },
  { name: 'max', lib: await load('libphonenumber-js/max') },
];
interface Vector { raw: string; region: string; e164: string | null; mobile: boolean }
const vectors = JSON.parse(readFileSync(new URL('../phone-vectors.json', import.meta.url), 'utf8')) as { cases: Vector[] };

for (const { name, lib } of sets) {
  const skip = lib === null && 'libphonenumber-js is not installed';
  const realParser: NumberParser = lib ? libphoneNumberParser(lib) : () => null;

  test(`libphonenumber (${name}): Iraqi formats become one E.164 number`, { skip }, () => {
    for (const s of ['0750 123 4567', '+964 750 123 4567', '00964750 123 4567', '٠٧٥٠١٢٣٤٥٦٧', '0750-123-4567', '+964 (0) 750 123 4567'])
      assert.deepEqual(realParser(s, 'IQ'), { e164: '+9647501234567', mobile: true }, s);
    assert.deepEqual(realParser('07701234567', 'IQ'), { e164: '+9647701234567', mobile: true });
    assert.deepEqual(realParser('+12025550143', 'IQ'), { e164: '+12025550143', mobile: true });     // US numbers are "fixed line or mobile": kept
  });
  test(`libphonenumber (${name}): landlines, junk and too-short numbers are dropped`, { skip }, () => {
    assert.deepEqual(realParser('01 234 5678', 'IQ'), { e164: '+96412345678', mobile: false });
    assert.equal(realParser('123', 'IQ'), null); assert.equal(realParser('hello', 'IQ'), null); assert.equal(realParser('', 'IQ'), null);
  });
  test(`prepareUpload with the real parser (${name})`, { skip }, () => {
    const p = prepareUpload([{ numbers: ['0750 123 4567'] }, { numbers: ['+964 750 123 4567', '01 234 5678'] }, { numbers: ['٠٧٧٠١٢٣٤٥٦٧'] }, { numbers: ['0750 000 0000'] }], { region: 'IQ', parse: realParser, ownE164: '+9647701234567' });
    assert.deepEqual(p.numbers, ['+9647500000000', '+9647501234567'].filter(n => p.numbers.includes(n)));
    assert.ok(p.numbers.includes('+9647501234567')); assert.ok(!p.numbers.includes('+9647701234567')); assert.equal(p.stats.landline, 1); assert.equal(p.stats.own, 1);
  });
  test(`libphonenumber (${name}): phone-vectors.json gives the same answers as the built-in parser`, { skip }, () => {
    for (const [i, v] of vectors.cases.entries()) {
      const want = v.e164 === null ? null : { e164: v.e164, mobile: v.mobile };
      assert.deepEqual(realParser(v.raw, v.region), want, `case ${i}`);
      assert.deepEqual(builtin(v.raw, v.region), want, `built-in case ${i}`);
    }
  });
  test(`libphonenumber (${name}): text around a number and extensions are refused, a bad region is not a crash`, { skip }, () => {
    assert.equal(realParser('call 0750 123 4567 now', 'IQ'), null);
    assert.equal(realParser('0750 123 4567 ext 5', 'IQ'), null);
    assert.equal(realParser('0750 123 4567', 'XX'), null);
    assert.equal(realParser('+999 1234567', 'IQ'), null);
    assert.equal(realParser('07201234567', 'IQ')?.mobile, false);                // 72x is not a mobile range: never uploaded, never accepted at sign-up
  });
}

test('libphoneNumberParser: when the library throws, the built-in parser answers', () => {
  const broken: LibphoneModule = { parsePhoneNumberFromString() { throw new Error('metadata missing'); } };
  const p = libphoneNumberParser(broken);
  assert.deepEqual(p('0750 123 4567', 'IQ'), builtin('0750 123 4567', 'IQ'));
  assert.equal(p('hello', 'IQ'), null);
});
test('libphoneNumberParser: the library never turns an invalid number into a mobile through the fallback', () => {
  const none: LibphoneModule = { parsePhoneNumberFromString() { return undefined; } };
  const p = libphoneNumberParser(none);
  assert.equal(p('0750 123 4567', 'IQ'), null);                                   // built-in says mobile, library says no: no
  assert.deepEqual(p('01 234 5678', 'IQ'), { e164: '+96412345678', mobile: false });
});
