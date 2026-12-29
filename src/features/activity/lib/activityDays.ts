/* Ported verbatim from the Activity brief, Appendix A.1 (tested there with 17 tests; the same tests run here:
   lib/__tests__/activityDays.test.mjs). Do not edit without keeping those tests green. */
/**
 * activityDays.ts — group a newest-first activity list into day sections,
 * and merge cursor pages without duplicates or "resurrected" deleted rows.
 *
 * Pure functions. No React, no network. Works in React Native (Hermes) and web.
 * Section labels are NOT produced here: the UI maps a section key to a locale key.
 */

export interface ActivityItem {
  id: string;
  /** When the activity happened, epoch milliseconds (UTC instant). */
  at: number;
}

export type SectionKey =
  | 'today'
  | 'yesterday'
  | 'thisWeek'
  | 'thisMonth'
  | `month:${string}` // month:YYYY-MM
  | 'unknown';

export interface Section<T> {
  key: SectionKey;
  items: T[];
}

const dayFormatters = new Map<string, Intl.DateTimeFormat>();

const zoneChecks = new Map<string, string>();

/** Falls back to UTC for an unknown time zone, so the screen never crashes. */
export function safeTimeZone(tz: string | undefined): string {
  if (!tz) return 'UTC';
  const known = zoneChecks.get(tz);
  if (known) return known;
  let result = tz;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz });
  } catch {
    result = 'UTC';
  }
  zoneChecks.set(tz, result);
  return result;
}

function formatter(tz: string): Intl.DateTimeFormat {
  let f = dayFormatters.get(tz);
  if (!f) {
    // en-CA + numeric parts: Latin digits whatever the UI language is.
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hourCycle: 'h23',
    });
    dayFormatters.set(tz, f);
  }
  return f;
}

/** Calendar day of an instant in a time zone, as "YYYY-MM-DD". */
export function localDayKey(at: number, timeZone: string): string {
  const parts = formatter(safeTimeZone(timeZone)).formatToParts(at);
  let y = '', m = '', d = '';
  for (const p of parts) {
    if (p.type === 'year') y = p.value;
    else if (p.type === 'month') m = p.value;
    else if (p.type === 'day') d = p.value;
  }
  return `${y}-${m}-${d}`;
}

function dayNumber(key: string): number {
  const [y = 1970, m = 1, d = 1] = key.split('-').map(Number);
  // Date.UTC has no daylight-saving gaps, so day arithmetic is exact.
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** 0 = Sunday ... 6 = Saturday, for a "YYYY-MM-DD" key. */
function weekday(key: string): number {
  return (dayNumber(key) + 4) % 7; // 1970-01-01 was a Thursday (4)
}

/**
 * Intl.Locale weekInfo.firstDay counts 1 = Monday ... 7 = Sunday.
 * This module counts 0 = Sunday ... 6 = Saturday. Convert with this helper.
 */
export function weekStartFromIntl(firstDay: number): number {
  const n = Math.trunc(firstDay);
  return ((n % 7) + 7) % 7;
}

export interface BucketOptions {
  timeZone: string;
  /** First day of the week: 0 Sunday, 1 Monday, ... 6 Saturday. Default 6 (Saturday). */
  weekStart?: number;
}

/**
 * Builds a function that puts one timestamp into a section. Everything that
 * depends only on "now" is computed once, so 5,000 rows cost one formatter call each.
 */
export function makeBucketer(now: number, opts: BucketOptions): (at: number) => SectionKey {
  const tz = safeTimeZone(opts.timeZone);
  const weekStart = ((opts.weekStart ?? 6) % 7 + 7) % 7;
  const todayKey = localDayKey(now, tz);
  const today = dayNumber(todayKey);
  const weekFloor = today - ((weekday(todayKey) - weekStart + 7) % 7);
  const thisMonthPrefix = todayKey.slice(0, 7);

  return (at: number): SectionKey => {
    if (!Number.isFinite(at)) return 'unknown';
    const itemKey = localDayKey(at, tz);
    const day = dayNumber(itemKey);
    if (day >= today) return 'today'; // also covers small clock skew into the future
    if (day === today - 1) return 'yesterday';
    if (day >= weekFloor) return 'thisWeek';
    const month = itemKey.slice(0, 7);
    return month === thisMonthPrefix ? 'thisMonth' : `month:${month}`;
  };
}

export function bucketFor(at: number, now: number, opts: BucketOptions): SectionKey {
  return makeBucketer(now, opts)(at);
}

/** Groups a list into contiguous sections, keeping the input order. */
export function groupByDay<T extends ActivityItem>(
  items: readonly T[],
  now: number,
  opts: BucketOptions,
): Section<T>[] {
  const out: Section<T>[] = [];
  const bucket = makeBucketer(now, opts);
  for (const item of items) {
    const key = bucket(item.at);
    const last = out[out.length - 1];
    if (last && last.key === key) last.items.push(item);
    else out.push({ key, items: [item] });
  }
  return out;
}

/** Newest first; equal times fall back to id so the order never flickers. */
function compare(a: ActivityItem, b: ActivityItem): number {
  if (a.at !== b.at) return b.at - a.at;
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}

/**
 * Merge a newly loaded page into the list on screen.
 * - drops ids the user already removed in this session (tombstones), so a late
 *   or cached page can never bring them back;
 * - removes duplicates, keeping the copy with the newest time (a reel watched
 *   again moves up);
 * - returns a new array sorted newest first.
 */
export function mergePage<T extends ActivityItem>(
  current: readonly T[],
  page: readonly T[],
  tombstones: ReadonlySet<string>,
): T[] {
  const byId = new Map<string, T>();
  for (const item of current) {
    if (!tombstones.has(item.id)) byId.set(item.id, item);
  }
  for (const item of page) {
    if (tombstones.has(item.id)) continue;
    const have = byId.get(item.id);
    if (!have || item.at > have.at) byId.set(item.id, item);
  }
  return [...byId.values()].sort(compare);
}
