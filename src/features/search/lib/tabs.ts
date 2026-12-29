/* =========================================================
   Which Explore tabs the v2 engine answers, and how they map to
   its `type` parameter. Legacy-only tabs (Questions, Answers,
   Research, Sounds) keep using `api.search`.

   v2 types: all | reels | posts | photos | people | tags
   (there is no `places` type: no place entities exist, so no tab).
   `PHOTOS` and `TAGS` exist only on the engine — the legacy search has neither.
   ========================================================= */
export type ExploreTab = 'ALL' | 'POST' | 'REEL' | 'PHOTOS' | 'USER' | 'TAGS' | 'QUESTION' | 'ANSWER' | 'RESEARCH' | 'SOUND'
export type EngineType = 'all' | 'reels' | 'posts' | 'photos' | 'people' | 'tags'

const ENGINE_TAB_TYPE: Partial<Record<ExploreTab, EngineType>> = {
  ALL: 'all', REEL: 'reels', POST: 'posts', PHOTOS: 'photos', USER: 'people', TAGS: 'tags',
}

export const isEngineTab = (tab: ExploreTab): boolean => tab in ENGINE_TAB_TYPE
export const engineTypeOf = (tab: ExploreTab): EngineType | null => ENGINE_TAB_TYPE[tab] ?? null

/** Legacy types appended under the engine's Top results so Q&A, research and
 *  sounds stay discoverable from the All tab. */
export const LEGACY_EXTRA_TYPES = ['QUESTION', 'RESEARCH', 'SOUND'] as const

export type TimeFilter = 'any' | '24h' | '7d' | '30d'
export type SortFilter = 'relevance' | 'newest' | 'most_liked'
export type LanguageFilter = 'any' | 'ar' | 'ckb' | 'kmr' | 'en'

export interface EngineFilters { time: TimeFilter; sort: SortFilter; language: LanguageFilter }
export const DEFAULT_FILTERS: EngineFilters = { time: 'any', sort: 'relevance', language: 'any' }

export const filtersActive = (f: EngineFilters): number =>
  (f.time !== 'any' ? 1 : 0) + (f.sort !== 'relevance' ? 1 : 0) + (f.language !== 'any' ? 1 : 0)

/** Query-string params for the engine: defaults are omitted so cache keys stay short. */
export function filterParams(f: EngineFilters): { time?: TimeFilter; sort?: SortFilter; language?: LanguageFilter } {
  return {
    time: f.time !== 'any' ? f.time : undefined,
    sort: f.sort !== 'relevance' ? f.sort : undefined,
    language: f.language !== 'any' ? f.language : undefined,
  }
}

/** The engine caps queries at 100 characters and rejects control characters. */
export function sanitizeQuery(raw: string): string {
  return String(raw ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100)
}
