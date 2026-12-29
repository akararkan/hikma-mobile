import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseNumber, regionOf, splitCountry, callingCodeOf, DIAL_CODES } from './phoneParser.js';
import { prepareUpload } from './contacts.js';

interface Vector { raw: string; region: string; e164: string | null; mobile: boolean }
const vectors = JSON.parse(readFileSync(new URL('../phone-vectors.json', import.meta.url), 'utf8')) as { cases: Vector[] };

test('phone-vectors.json: every case gives the exact E.164 number and mobile flag (null = rejected)', () => {
  assert.ok(vectors.cases.length >= 30);
  for (const [i, v] of vectors.cases.entries()) {
    const got = parseNumber(v.raw, v.region);
    if (v.e164 === null) assert.equal(got, null, `case ${i}`);
    else assert.deepEqual(got, { e164: v.e164, mobile: v.mobile }, `case ${i}`);
  }
});
test('Iraq: 7xx needs exactly 10 digits, second digit 3-9 is a mobile, 8-9 digit others are landlines', () => {
  for (let d = 0; d <= 9; d++) assert.deepEqual(parseNumber(`07${d}01234567`, 'IQ'), { e164: `+9647${d}01234567`, mobile: d >= 3 });
  assert.equal(parseNumber('075012345', 'IQ'), null); assert.equal(parseNumber('07501234567', 'IQ')?.e164, '+9647501234567');
  assert.equal(parseNumber('075012345678', 'IQ'), null);
  assert.deepEqual(parseNumber('012345678', 'IQ'), { e164: '+96412345678', mobile: false });   // 8 digits
  assert.deepEqual(parseNumber('0112345678', 'IQ'), { e164: '+964112345678', mobile: false });   // 9 digits
  assert.equal(parseNumber('01234567', 'IQ'), null);       // 7 digits
  assert.equal(parseNumber('01234567890', 'IQ'), null);    // 10 digits, not starting with 7
});
test('international: longest prefix of 1-3 digits, unknown code rejected, 8-15 digit band', () => {
  assert.equal(parseNumber('+7 912 345 6789', 'IQ')?.e164, '+79123456789');
  assert.equal(parseNumber('+1 809 555 1234', 'IQ')?.e164, '+18095551234');
  assert.equal(parseNumber('+964', 'IQ'), null); assert.equal(parseNumber('+', 'IQ'), null); assert.equal(parseNumber('++9647501234567', 'IQ'), null);
  assert.equal(parseNumber('+999 1234567', 'IQ'), null);
  assert.equal(parseNumber('+44 123', 'IQ'), null);                                   // 5 digits in total
  assert.notEqual(parseNumber('+44 1234 5678', 'IQ'), null);                          // 10 digits
  assert.equal(parseNumber('+' + '4'.repeat(15), 'IQ')?.e164, '+' + '4'.repeat(15));  // 15 digits is the maximum
  assert.equal(parseNumber('+' + '4'.repeat(16), 'IQ'), null);
  assert.equal(parseNumber('+4412345', 'IQ'), null);                                  // 7 digits is below the band
  assert.equal(parseNumber('+441234567', 'IQ')?.e164, '+441234567');                  // 9 digits ok
});
test('national input: one leading 0 is stripped, the region decides the calling code, unknown region rejected', () => {
  assert.equal(parseNumber('0532 123 45 67', 'tr')?.e164, '+905321234567');           // region is case-insensitive
  assert.equal(parseNumber('00532 123 45 67', 'TR')?.e164, '+5321234567');           // "00" means international: calling code 53 (Cuba), not Turkey
  assert.equal(parseNumber('5321234567', 'TR')?.e164, '+905321234567');
  assert.equal(parseNumber('7911 123456', 'GB')?.e164, '+447911123456');
  assert.equal(parseNumber('415 555 2671', 'US')?.e164, '+14155552671');
  assert.equal(parseNumber('415 555 2671', 'CA')?.e164, '+14155552671');
  assert.equal(parseNumber('684 555 1234', 'AS')?.e164, '+16845551234');              // area-code dials still use calling code 1
  assert.equal(parseNumber('0750 123 4567', 'XX'), null); assert.equal(parseNumber('0750 123 4567', ''), null);
});
test('separators and digit scripts', () => {
  assert.equal(parseNumber('٠٧٥٠-١٢٣-٤٥٦٧', 'IQ')?.e164, '+9647501234567');             // Arabic-Indic
  assert.equal(parseNumber('۰۷۵۰ ۱۲۳ ۴۵۶۷', 'IQ')?.e164, '+9647501234567');            // Persian
  assert.equal(parseNumber('+964.750.123.4567', 'IQ')?.e164, '+9647501234567');
  assert.equal(parseNumber(' +964 (750) 123-4567 ', 'IQ')?.e164, '+9647501234567');
  assert.equal(parseNumber('+964(0)7501234567', 'IQ')?.e164, '+9647501234567');
  assert.equal(parseNumber('+90 (0) 532 123 45 67', 'IQ')?.e164, '+905321234567');
  assert.equal(parseNumber('0750 123 4567 ext 5', 'IQ'), null);
  assert.equal(parseNumber('0750 123 4567#', 'IQ'), null);
  assert.equal(parseNumber('07501234567+', 'IQ'), null);
  assert.equal(parseNumber('٧٥٠ abc', 'IQ'), null);
  assert.equal(parseNumber('()', 'IQ'), null); assert.equal(parseNumber('   ', 'IQ'), null);
});
test('regionOf and splitCountry', () => {
  assert.equal(regionOf('+9647501234567'), 'IQ'); assert.equal(regionOf('+905321234567'), 'TR'); assert.equal(regionOf('+447911123456'), 'GB');
  assert.equal(regionOf('+14155552671'), 'US'); assert.equal(regionOf('+18095551234'), 'DO'); assert.equal(regionOf('+16845551234'), 'AS');
  assert.equal(regionOf('+79123456789'), 'RU'); assert.equal(regionOf('+9991234567'), null); assert.equal(regionOf('9647501234567'), null); assert.equal(regionOf(''), null);
  assert.deepEqual(splitCountry('+9647501234567'), { calling: '964', national: '7501234567' });
  assert.deepEqual(splitCountry('+14155552671'), { calling: '1', national: '4155552671' });
  assert.deepEqual(splitCountry('+905321234567'), { calling: '90', national: '5321234567' });
  assert.equal(splitCountry('+9991234567'), null); assert.equal(splitCountry('9647501234567'), null); assert.equal(splitCountry('+'), null);
});
test('dial-code table: unique regions, every dial is digits, calling codes round-trip', () => {
  assert.equal(new Set(DIAL_CODES.map(([r]) => r)).size, DIAL_CODES.length);
  for (const [r, d] of DIAL_CODES) {
    assert.match(r, /^[A-Z]{2}$/u); assert.match(d, /^[1-9]\d{0,3}$/u);
    const c = callingCodeOf(r)!; assert.ok(c.length >= 1 && c.length <= 3 && d.startsWith(c), r);
    assert.deepEqual(splitCountry('+' + d + '5551234')?.calling, c, r);
  }
  assert.equal(callingCodeOf('IQ'), '964'); assert.equal(callingCodeOf('iq'), '964'); assert.equal(callingCodeOf('ZZ'), null);
});
test('works as the NumberParser of prepareUpload', () => {
  const p = prepareUpload([{ numbers: ['0750 123 4567'] }, { numbers: ['+964 750 123 4567', '01 234 5678'] }, { numbers: ['٠٧٧٠١٢٣٤٥٦٧'] }, { numbers: ['junk'] }],
    { region: 'IQ', parse: parseNumber, ownE164: '+9647701234567' });
  assert.deepEqual(p.numbers, ['+9647501234567']);
  assert.equal(p.stats.landline, 1); assert.equal(p.stats.own, 1); assert.equal(p.stats.invalid, 1); assert.equal(p.stats.duplicate, 1);
});
