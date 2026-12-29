/* =========================================================
   Search use cases — the typed-query + history rules from
   TabExploreScreen / SearchHistoryScreen as React-free functions.
   The FIRST parameter is the gateway contract.

     searchTyped        one cursor page for a tab; blank → empty, no wire call
     searchPreview      the small typeahead window (size 8, all types)
     mergeResults       append a page, dropping rows already shown
     recordSearch       local "recent searches" with case-insensitive dedupe
     loadRemoteHistory  the server-recorded search trail (GLOBAL/HASHTAG_SEARCH)

   Cursor mode is entered WITH a cursor: `gw.stream` injects the head
   sentinel on the first page so `nextCursor` actually comes back —
   a "load more" built on offset paging would re-serve page 0 for ever.
   ========================================================= */
import type { SearchGateway, SearchResponse, SearchResult } from '../types'

export type SearchTab = 'ALL' | 'POST' | 'REEL' | 'QUESTION' | 'ANSWER' | 'RESEARCH' | 'USER' | 'SOUND'

/** The tab → `types=` filter. ALL searches every type. */
export const tabToTypes = (tab: SearchTab): string[] | undefined => (tab === 'ALL' ? undefined : [tab])

export interface TypedPage {
  items: SearchResult[]
  /** '' / null ends the tab. Opaque — never decode or synthesise one. */
  nextCursor: string | null
  /** A 200 with the index down: banner, not an error toast. */
  degraded: boolean
  query: string
}

const EMPTY: TypedPage = { items: [], nextCursor: null, degraded: false, query: '' }

/** One page for a tab. A blank query never reaches the wire. */
export async function searchTyped(
  gw: SearchGateway,
  q: string,
  opts: { tab?: SearchTab; cursor?: string | null; size?: number; signal?: AbortSignal } = {},
): Promise<TypedPage> {
  const term = q.trim()
  if (!term) return { ...EMPTY, query: q }
  const res: SearchResponse = await gw.stream(term, {
    types: tabToTypes(opts.tab ?? 'ALL'),
    cursor: opts.cursor ?? undefined,
    size: opts.size ?? 20,
    signal: opts.signal,
  })
  return { items: res.results, nextCursor: res.nextCursor || null, degraded: res.degraded, query: res.query }
}

/** The typeahead window: a handful of rows across all types. */
export const searchPreview = (gw: SearchGateway, q: string, signal?: AbortSignal) =>
  searchTyped(gw, q, { tab: 'ALL', size: 8, signal })

/** Key a hit is deduplicated on (a ranked merge can re-emit a row across pages). */
export const hitKey = (h: Pick<SearchResult, 'contentType' | 'contentId'>) => `${h.contentType}:${h.contentId}`

/** Append `next` to `prev`, dropping rows already present — a duplicate key is
 *  a hard crash in a virtualised list. */
export function mergeResults(prev: SearchResult[], next: SearchResult[]): SearchResult[] {
  const seen = new Set<string>()
  return [...prev, ...next].filter(h => { const k = hitKey(h); if (seen.has(k)) return false; seen.add(k); return true })
}

/* ---------- history ---------- */

export type RecentKind = 'text' | 'tag'
export interface RecentSearch { q: string; kind: RecentKind; at: number }

/** Where recents live (the app backs it with MMKV; tests pass a fake). */
export interface RecentSearchStore {
  list(): RecentSearch[]
  write(next: RecentSearch[]): void
}

export const RECENTS_CAP = 12

/** Most-recent-first, deduped case-insensitively ("Zakat" must not sit above
 *  "zakat"), capped. Returns the new list. Blank terms are ignored. */
export function recordSearch(store: RecentSearchStore, term: string, kind: RecentKind = 'text', at: number = Date.now()): RecentSearch[] {
  const q = String(term || '').trim()
  if (!q) return store.list()
  const next = [{ q, kind, at }, ...store.list().filter(r => r.q.toLowerCase() !== q.toLowerCase())].slice(0, RECENTS_CAP)
  store.write(next)
  return next
}

export function forgetSearch(store: RecentSearchStore, term: string): RecentSearch[] {
  const next = store.list().filter(r => r.q.toLowerCase() !== term.toLowerCase())
  store.write(next)
  return next
}

/** The slice of the activity gateway the history needs (structural, so this
 *  feature does not import another). */
export interface SearchTrailSource {
  list(opts: { types?: any[]; to?: string; size?: number; signal?: AbortSignal }): Promise<{ id: string; type: string | null; label: string; createdAt: string }[]>
}

export const SEARCH_TRAIL_TYPES = ['GLOBAL_SEARCH', 'HASHTAG_SEARCH']

/** Server-recorded search rows, newest first. Walks back with the inclusive
 *  `to` bound; `knownIds` (anchor + on-screen rows) are dropped, and an empty
 *  result means the end. */
export async function loadRemoteHistory(
  source: SearchTrailSource,
  opts: { anchor?: string | null; size?: number; knownIds?: Iterable<string>; signal?: AbortSignal } = {},
) {
  const size = opts.size ?? 30
  const rows = await source.list({ types: SEARCH_TRAIL_TYPES, to: opts.anchor ?? undefined, size, signal: opts.signal })
  const known = new Set(opts.knownIds ?? [])
  const items = rows.filter(r => !known.has(r.id))
  return { items, done: rows.length < size || (!!opts.anchor && !items.length) }
}
