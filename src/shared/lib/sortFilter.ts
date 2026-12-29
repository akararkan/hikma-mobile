// sortFilter.ts — one model for sorting and filtering lists (comments, activity, and later search, notifications…).
// Pure logic: state validation, a stable query string, a filter hash for cursors, a gate for late responses.

export type SortMode = 'newest' | 'relevant' | 'oldest';

export interface SurfaceConfig {
  readonly sorts: readonly SortMode[];
  readonly defaultSort: SortMode;
  /** enum filters: name -> allowed values; the FIRST value is the default */
  readonly filters: Readonly<Record<string, readonly string[]>>;
  /** the surface also accepts a from / to date range (YYYY-MM-DD) */
  readonly dates?: boolean;
}

export const SURFACES = {
  comments: { sorts: ['relevant', 'newest', 'oldest'], defaultSort: 'relevant', filters: { scope: ['all', 'following', 'mine'] } },
  activity: { sorts: ['newest', 'relevant', 'oldest'], defaultSort: 'newest', filters: { type: ['all', 'post', 'reel', 'story'] }, dates: true },
  /* Nibras: the Searches tab of Your Activity filters by kind of search, not by content type (one config entry, §5.1). */
  activitySearch: { sorts: ['newest', 'oldest'], defaultSort: 'newest', filters: { type: ['all', 'text', 'hashtag'] }, dates: true },
} as const satisfies Record<string, SurfaceConfig>;
export type SurfaceName = keyof typeof SURFACES;

export interface State {
  readonly sort: SortMode;
  readonly filters: Readonly<Record<string, string>>;
  readonly from: string | null;
  readonly to: string | null;
}

function validDate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * Turn anything (a query string object, saved settings, a bad link) into a valid state. Never throws.
 * `allowed` = the sorts this screen really supports right now (e.g. an Activity tab with no relevance score
 * passes ['newest','oldest']). A sort outside it falls back to the default, or to the first allowed one.
 */
export function normalize(surface: SurfaceName, raw: Record<string, unknown> | null | undefined, allowed?: readonly SortMode[]): State {
  const cfg: SurfaceConfig = SURFACES[surface];
  const r = raw ?? {};
  const ok = (m: SortMode): boolean => cfg.sorts.includes(m) && (allowed === undefined || allowed.includes(m));
  const fallback: SortMode = ok(cfg.defaultSort) ? cfg.defaultSort : (cfg.sorts.find(ok) ?? cfg.defaultSort);
  const sort = ok(r['sort'] as SortMode) ? (r['sort'] as SortMode) : fallback;
  const filters: Record<string, string> = {};
  for (const [name, values] of Object.entries(cfg.filters)) {
    const v = r[name];
    filters[name] = typeof v === 'string' && values.includes(v) ? v : values[0]!;
  }
  let from: string | null = null, to: string | null = null;
  if (cfg.dates && validDate(r['from']) && validDate(r['to']) && (r['from'] as string) <= (r['to'] as string)) {
    from = r['from'] as string; to = r['to'] as string;
  }
  return { sort, filters, from, to };
}

export function isDefault(surface: SurfaceName, s: State): boolean {
  const d = normalize(surface, {});
  return s.sort === d.sort && s.from === null && s.to === null && Object.keys(d.filters).every(k => s.filters[k] === d.filters[k]);
}
/** The number shown on the filter button: filters and dates that are not default. The sort is not counted. */
export function activeCount(surface: SurfaceName, s: State): number {
  const d = normalize(surface, {});
  let n = Object.keys(d.filters).filter(k => s.filters[k] !== d.filters[k]).length;
  if (s.from !== null && s.to !== null) n++;
  return n;
}

/** Canonical query string: fixed key order, default values omitted. The same state always gives the same text. */
export function toQuery(surface: SurfaceName, s: State): string {
  const d = normalize(surface, {});
  const parts: string[] = [];
  const names = Object.keys(d.filters).sort();
  for (const k of names) if (s.filters[k] !== d.filters[k]) parts.push(`${k}=${encodeURIComponent(s.filters[k]!)}`);
  if (s.from !== null && s.to !== null) parts.push(`from=${s.from}`, `to=${s.to}`);
  if (s.sort !== d.sort) parts.push(`sort=${s.sort}`);
  return parts.join('&');
}
export function fromQuery(surface: SurfaceName, qs: string, allowed?: readonly SortMode[]): State {
  const raw: Record<string, string> = {};
  for (const part of qs.replace(/^\?/, '').split('&')) {
    if (!part) continue;
    const i = part.indexOf('=');
    const k = i === -1 ? part : part.slice(0, i);
    let v = i === -1 ? '' : part.slice(i + 1);
    try { v = decodeURIComponent(v); } catch { continue; }
    if (!(k in raw)) raw[k] = v;       // first one wins, so a repeated key cannot override
  }
  return normalize(surface, raw, allowed);
}

/** Small stable hash (FNV-1a, 32 bit) of the filters (NOT the sort). A cursor carries it; a different hash = refuse the cursor. */
export function filterHash(surface: SurfaceName, s: State): string {
  const d = normalize(surface, {});
  const parts = Object.keys(d.filters).sort().map(k => `${k}=${s.filters[k]}`);
  parts.push(`from=${s.from ?? ''}`, `to=${s.to ?? ''}`);
  let h = 0x811c9dc5;
  for (const ch of parts.join('&')) { h ^= ch.codePointAt(0)!; h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** Ignore answers to old requests: call next() when you send, isCurrent(token) when the answer arrives. */
export class RequestGate {
  private n = 0;
  next(): number { return ++this.n; }
  isCurrent(token: number): boolean { return token === this.n; }
  /** A filter or sort change, or leaving the screen, makes every answer in flight stale. */
  invalidate(): void { this.n++; }
}
