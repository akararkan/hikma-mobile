/* =========================================================
   Unified search contract — GET /api/v1/search.
   Shapes mirror normalize() + adapters.searchHit().

   Cursor mode is ENTERED WITH a cursor: `stream()` injects the
   head sentinel on the first page so `nextCursor` comes back and
   the next call actually advances. `page()` is offset-only.
   ========================================================= */

export type SearchContentType = 'POST' | 'REEL' | 'QUESTION' | 'ANSWER' | 'RESEARCH' | 'USER' | 'SOUND'

/** One result row. Field meanings FLIP by type: `authorUsername` is the
 *  account's own username on USER, `authorName` the ARTIST on SOUND.
 *  `score` is ordering only and must never be rendered. */
export interface SearchResult {
  /** Back-compat alias of contentType. */
  type: string
  /** Back-compat alias of contentId. */
  id: string
  contentType: string
  contentId: string
  /** ANSWER only, always present there: the owning question. */
  parentId: string | null
  score: number
  titlePreview: string
  authorUsername: string
  authorName: string
  createdAt: string | null
  time: string
}

export interface SearchResponse {
  query: string
  /** What the server actually searched. */
  types: string[]
  page: number
  size: number
  /** A 200 with the index down: banner, not an error toast. */
  degraded: boolean
  /** '' ends the result set. Opaque — never decode or synthesise one. */
  nextCursor: string
  results: SearchResult[]
}

export interface SearchStreamOptions {
  types?: string[]
  cursor?: string | null
  /** Clamped to 1..100, default 20. */
  size?: number
  /** false → bare {contentType, contentId, score} hits. */
  expand?: boolean
  /** Live-typing surfaces MUST abort the previous call. */
  signal?: AbortSignal
}

export interface SearchPageOptions {
  types?: string[]
  page?: number
  size?: number
  expand?: boolean
  signal?: AbortSignal
}

export interface SearchQueryOptions extends SearchStreamOptions {
  page?: number
}

export interface SearchGateway {
  SEARCH_TYPES: string[]
  CURSOR_HEAD: string
  /** Route for a hit — where a click should land (null = not openable). */
  hitHref(hit: Pick<SearchResult, 'contentType' | 'contentId' | 'parentId'> | null | undefined): string | null
  /** Cursor paging — preferred. A blank query short-circuits to an empty result. */
  stream(q: string, opts?: SearchStreamOptions): Promise<SearchResponse>
  /** Offset paging (legacy shape; no nextCursor). */
  page(q: string, opts?: SearchPageOptions): Promise<SearchResponse>
  /** The raw endpoint: no cursor → no nextCursor. */
  query(q: string, opts?: SearchQueryOptions): Promise<SearchResponse>
}

declare module '@/shared/api/registry' {
  interface Gateways {
    search: SearchGateway
  }
}
