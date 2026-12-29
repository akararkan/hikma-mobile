/* Appendix A.2 of the Activity brief, run unchanged except for TypeScript annotations (node --test). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bucketFor, groupByDay, weekStartFromIntl, localDayKey, mergePage, safeTimeZone,
} from '../activityDays.ts';

const BAGHDAD = 'Asia/Baghdad';
const NY = 'America/New_York';
const t = (iso) => Date.parse(iso);

// "Now" = Thursday 24 December 2026, 10:40 in Baghdad (UTC+3).
const NOW = t('2026-12-24T07:40:00Z');

test('day key follows the time zone, not UTC', () => {
  const instant = t('2026-12-24T21:30:00Z');
  assert.equal(localDayKey(instant, BAGHDAD), '2026-12-25'); // 00:30 next day
  assert.equal(localDayKey(instant, NY), '2026-12-24');
  assert.equal(localDayKey(instant, 'UTC'), '2026-12-24');
});

test('day key is exact around the daylight-saving changes', () => {
  // Spring forward, New York, 8 March 2026: local midnight is 05:00Z.
  assert.equal(localDayKey(t('2026-03-08T04:59:59Z'), NY), '2026-03-07');
  assert.equal(localDayKey(t('2026-03-08T05:00:00Z'), NY), '2026-03-08');
  assert.equal(localDayKey(t('2026-03-09T03:59:59Z'), NY), '2026-03-08'); // 23-hour day
  assert.equal(localDayKey(t('2026-03-09T04:00:00Z'), NY), '2026-03-09');
  // Fall back, 1 November 2026: a 25-hour day.
  assert.equal(localDayKey(t('2026-11-01T03:59:59Z'), NY), '2026-10-31');
  assert.equal(localDayKey(t('2026-11-01T04:00:00Z'), NY), '2026-11-01');
  assert.equal(localDayKey(t('2026-11-02T04:59:59Z'), NY), '2026-11-01');
  assert.equal(localDayKey(t('2026-11-02T05:00:00Z'), NY), '2026-11-02');
});

test('digits are Latin whatever the device language', () => {
  assert.match(localDayKey(NOW, BAGHDAD), /^\d{4}-\d{2}-\d{2}$/);
});

test('today and yesterday use local midnight', () => {
  const o = { timeZone: BAGHDAD };
  assert.equal(bucketFor(t('2026-12-23T21:00:00Z'), NOW, o), 'today');     // 00:00 on the 24th
  assert.equal(bucketFor(t('2026-12-23T20:59:59Z'), NOW, o), 'yesterday'); // 23:59 on the 23rd
  assert.equal(bucketFor(t('2026-12-22T21:00:00Z'), NOW, o), 'yesterday');
  assert.equal(bucketFor(t('2026-12-22T20:59:59Z'), NOW, o), 'thisWeek');  // 22nd, Tuesday
});

test('week start decides "this week" (Saturday vs Monday)', () => {
  // 24 Dec 2026 is a Thursday. Saturday week starts 19 Dec; Monday week starts 21 Dec.
  const sunday20 = t('2026-12-20T09:00:00Z');
  const friday18 = t('2026-12-18T09:00:00Z');
  assert.equal(bucketFor(sunday20, NOW, { timeZone: BAGHDAD, weekStart: 6 }), 'thisWeek');
  assert.equal(bucketFor(sunday20, NOW, { timeZone: BAGHDAD, weekStart: 1 }), 'thisMonth');
  assert.equal(bucketFor(friday18, NOW, { timeZone: BAGHDAD, weekStart: 6 }), 'thisMonth');
});

test('a week that crosses a month boundary stays "this week"', () => {
  const now = t('2027-01-02T08:00:00Z'); // Saturday 2 Jan 2027
  const o = { timeZone: BAGHDAD, weekStart: 1 }; // Monday week starts 28 Dec
  assert.equal(bucketFor(t('2026-12-30T08:00:00Z'), now, o), 'thisWeek');
  assert.equal(bucketFor(t('2026-12-27T08:00:00Z'), now, o), 'month:2026-12');
});

test('older months and previous years get their own section key', () => {
  const o = { timeZone: BAGHDAD };
  assert.equal(bucketFor(t('2026-11-15T08:00:00Z'), NOW, o), 'month:2026-11');
  assert.equal(bucketFor(t('2025-12-24T08:00:00Z'), NOW, o), 'month:2025-12');
});

test('a time slightly in the future (clock skew) is "today"', () => {
  assert.equal(bucketFor(NOW + 5 * 60_000, NOW, { timeZone: BAGHDAD }), 'today');
});

test('bad data and bad time zone never throw', () => {
  assert.equal(bucketFor(Number.NaN, NOW, { timeZone: BAGHDAD }), 'unknown');
  assert.equal(safeTimeZone('Not/AZone'), 'UTC');
  assert.equal(safeTimeZone(undefined), 'UTC');
  assert.doesNotThrow(() => bucketFor(NOW, NOW, { timeZone: 'Not/AZone' }));
});

test('weekStart outside 0..6 is normalised', () => {
  const o7 = { timeZone: BAGHDAD, weekStart: 7 };   // same as Sunday
  const o0 = { timeZone: BAGHDAD, weekStart: 0 };
  const at = t('2026-12-20T09:00:00Z');
  assert.equal(bucketFor(at, NOW, o7), bucketFor(at, NOW, o0));
});

test('groupByDay keeps order and builds contiguous sections', () => {
  const items = [
    { id: 'a', at: t('2026-12-24T06:00:00Z') },
    { id: 'b', at: t('2026-12-24T01:00:00Z') },
    { id: 'c', at: t('2026-12-23T12:00:00Z') },
    { id: 'd', at: t('2026-12-20T12:00:00Z') },
    { id: 'e', at: t('2026-11-02T12:00:00Z') },
  ];
  const s = groupByDay(items, NOW, { timeZone: BAGHDAD, weekStart: 6 });
  assert.deepEqual(s.map((x) => x.key), ['today', 'yesterday', 'thisWeek', 'month:2026-11']);
  assert.deepEqual(s.map((x) => x.items.map((i) => i.id)), [['a', 'b'], ['c'], ['d'], ['e']]);
  assert.deepEqual(groupByDay([], NOW, { timeZone: BAGHDAD }), []);
});

test('mergePage removes duplicates, keeps the newest copy and sorts', () => {
  const current = [{ id: '1', at: 300 }, { id: '2', at: 200 }];
  const page = [{ id: '2', at: 250 }, { id: '3', at: 100 }];
  const out = mergePage(current, page, new Set());
  assert.deepEqual(out.map((i) => [i.id, i.at]), [['1', 300], ['2', 250], ['3', 100]]);
});

test('mergePage never brings back a removed item', () => {
  const tomb = new Set(['2']);
  const out = mergePage([{ id: '1', at: 300 }], [{ id: '2', at: 250 }, { id: '3', at: 100 }], tomb);
  assert.deepEqual(out.map((i) => i.id), ['1', '3']);
  // also removes it if it is already on screen
  const out2 = mergePage([{ id: '2', at: 250 }], [], tomb);
  assert.deepEqual(out2, []);
});

test('equal times sort by id so the order is stable', () => {
  const a = mergePage([], [{ id: '9', at: 5 }, { id: '10', at: 5 }, { id: '8', at: 5 }], new Set());
  const b = mergePage([], [{ id: '8', at: 5 }, { id: '10', at: 5 }, { id: '9', at: 5 }], new Set());
  assert.deepEqual(a.map((i) => i.id), b.map((i) => i.id));
});

test('mergePage does not change its inputs', () => {
  const current = Object.freeze([Object.freeze({ id: '1', at: 1 })]);
  const page = Object.freeze([Object.freeze({ id: '2', at: 2 })]);
  assert.doesNotThrow(() => mergePage(current, page, new Set()));
});

test('5,000 items group quickly', () => {
  const items = Array.from({ length: 5000 }, (_, i) => ({ id: String(i), at: NOW - i * 3_600_000 }));
  const t0 = performance.now();
  const s = groupByDay(items, NOW, { timeZone: BAGHDAD });
  const ms = performance.now() - t0;
  assert.ok(s.length > 5);
  assert.ok(ms < 500, `took ${ms.toFixed(1)} ms`);
  console.log(`# 5000 items grouped in ${ms.toFixed(1)} ms into ${s.length} sections`);
});

test('Intl firstDay (1 = Monday ... 7 = Sunday) converts to 0 = Sunday ... 6 = Saturday', () => {
  assert.equal(weekStartFromIntl(7), 0);
  assert.equal(weekStartFromIntl(6), 6);
  assert.equal(weekStartFromIntl(1), 1);
  const iraq = new Intl.Locale('ar-IQ');
  if (iraq.getWeekInfo) assert.equal(weekStartFromIntl(iraq.getWeekInfo().firstDay), 6); // Saturday
});
