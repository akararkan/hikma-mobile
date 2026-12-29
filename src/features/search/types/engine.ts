/* =========================================================
   Tag & search engine v2 — contract types.
   Shapes mirror the backend DTOs (SearchDtos.java, docs/search/
   TAG_SEARCH.md §7). The legacy `search` gateway (Elasticsearch
   fan-out: posts, Q&A, research, sounds, users) is a different
   contract and stays as it is; v2 answers posts, reels, people
   and tags and is addressed at `/api/v1/search/v2`.

   `ranges` in highlights are [start, end) in UTF-16 code units of
   the returned caption. `score` is never sent to clients.
   ========================================================= */
import type { EngineType, TimeFilter, SortFilter, LanguageFilter } from '../lib/tabs'

export interface EngineAuthor {
  id: string
  handle: string
  displayName: string
  avatarUrl: string | null
  verified: boolean
}

export interface EngineHighlight { field: string; ranges: [number, number][] }
export interface EngineSocial { label: string; count: number }

export interface EngineContentItem {
  contentType: 'POST' | 'REEL'
  id: string
  author: EngineAuthor | null
  /** Caption WITHOUT hashtags, ≤ 280 chars. Highlight ranges index into it. */
  caption: string
  tags: string[]
  thumbnailUrl: string | null
  durationSec: number | null
  /** caption | tags | ocr | speech | alt | place */
  matchedOn: string[]
  highlights: EngineHighlight[]
  social: EngineSocial | null
  /** The feed's own item (counters, media, likedByMe…). Opaque here. */
  item?: Record<string, unknown> | null
}

export type TagStatus = 'ACTIVE' | 'PENDING_REVIEW' | 'RESTRICTED' | 'HIDDEN' | 'BANNED'

export interface TagRef { key: string; displayName: string; postCount: number; status: TagStatus | string }
export interface TagCard extends TagRef {
  following: boolean
  description: Record<string, string> | null
  trending: boolean
}

export interface EnginePerson {
  id: string
  handle: string
  displayName: string
  avatarUrl: string | null
  verified: boolean
  /** handle | name */
  matchedOn: string
}

export type EngineSection =
  | { type: 'TAG_CARD'; tag: TagCard }
  | { type: 'CONTENT'; items: EngineContentItem[] }
  | { type: 'PEOPLE'; people: EnginePerson[] }
  | { type: 'TAGS'; tags: TagRef[] }

export interface EngineQueryInfo {
  raw: string
  normalized: string
  language: string | null
  intent: 'TAG' | 'PERSON' | 'PLACE' | 'TOPIC' | 'NAVIGATIONAL' | string
  correctedFrom: string | null
}

export interface EngineMeta {
  tookMs: number
  rankingVersion: number
  snapshotId: string | null
  /** Send back in feedback events. */
  queryId: string | null
  degraded: boolean
  /** `visibility-gate` means the page is EMPTY on purpose (fail-closed). */
  degradedStages: string[]
  resultCount: number
}

export interface EngineSearchResponse {
  query: EngineQueryInfo
  sections: EngineSection[]
  relatedSearches: string[]
  relatedTags: TagRef[]
  /** The key, plus the owner's wording when it has been written (admin "support cards"; null fields until then). */
  supportCard: SupportCardInfo | null
  nextCursor: string | null
  meta: EngineMeta
}

export interface EngineSearchOptions {
  type?: EngineType
  time?: TimeFilter
  sort?: SortFilter
  language?: LanguageFilter
  cursor?: string | null
  limit?: number
  signal?: AbortSignal
}

export type SuggestionType = 'TAG' | 'PERSON' | 'QUERY' | 'RECENT'
export interface EngineSuggestion {
  type: SuggestionType
  text: string
  key: string | null
  subtitle: string | null
  count: number
  avatarUrl: string | null
}
export interface EngineSuggestResponse { query: string; suggestions: EngineSuggestion[]; tookMs: number }

export interface EngineTrendingTag { type: 'TAG'; key: string; displayName: string; postCount: number; velocity: number; pinned: boolean }
export interface EngineTrending { region: string; language: string | null; tags: EngineTrendingTag[]; searches: string[] }

export interface EngineHistoryItem { query: string; at: string }
export interface EngineSettings { historyEnabled: boolean; personalizationEnabled: boolean; hiddenFromSearch: boolean }

export interface EngineFeedbackEvent {
  queryId: string
  contentType: 'POST' | 'REEL'
  contentId: string
  position: number
  event: 'IMPRESSION' | 'CLICK' | 'WATCH_COMPLETE' | 'SAVE' | 'SHARE' | 'FOLLOW'
  dwellMs?: number
}

export interface SearchEngineGateway {
  search(q: string, opts?: EngineSearchOptions): Promise<EngineSearchResponse>
  suggest(q: string, opts?: { types?: SuggestionType[]; limit?: number; signal?: AbortSignal }): Promise<EngineSuggestResponse>
  trending(opts?: { language?: string; limit?: number; signal?: AbortSignal }): Promise<EngineTrending>
  history(opts?: { limit?: number; signal?: AbortSignal }): Promise<EngineHistoryItem[]>
  /** No `q` → clear all; with `q` → forget that one search. */
  clearHistory(q?: string): Promise<void>
  settings(opts?: { signal?: AbortSignal }): Promise<EngineSettings>
  saveSettings(patch: Partial<EngineSettings>): Promise<EngineSettings>
  feedback(events: EngineFeedbackEvent[]): Promise<{ accepted: number }>
}

export interface TagPageHeader {
  key: string
  displayName: string
  status: TagStatus | string
  postCount: number
  following: boolean
  followEnabled: boolean
  relatedTags: TagRef[]
}

export interface TagContentPageV2 {
  tag: TagCard
  items: EngineContentItem[]
  related: TagRef[]
  nextCursor: string | null
}

export interface TagSuggestionV2 { key: string; displayName: string; postCount: number; status: string }
export interface AutoTagSuggestion { key: string; displayName: string; confidence: number; basis: 'word' | 'phrase' | string; postCount: number }
export interface TagCheckResult { tags: Record<string, TagStatus | string>; count: number; max: number }

export interface TagEngineGateway {
  page(key: string, opts?: { signal?: AbortSignal }): Promise<TagPageHeader>
  content(key: string, opts?: { tab?: 'top' | 'recent'; type?: EngineType; cursor?: string | null; limit?: number; signal?: AbortSignal }): Promise<TagContentPageV2>
  suggest(q: string, opts?: { limit?: number; signal?: AbortSignal }): Promise<TagSuggestionV2[]>
  autoSuggest(caption: string, opts?: { signal?: AbortSignal }): Promise<AutoTagSuggestion[]>
  check(input: { caption?: string; tags?: string[] }, opts?: { signal?: AbortSignal }): Promise<TagCheckResult>
  follow(key: string): Promise<void>
  unfollow(key: string): Promise<void>
}

declare module '@/shared/api/registry' {
  interface Gateways {
    searchEngine: SearchEngineGateway
    tagEngine: TagEngineGateway
  }
}

/** Search response `supportCard` (backend TAG_SEARCH.md "Sensitive queries"): the wording comes from the owner, in the
 *  query's language, else English, else any saved language. */
export interface SupportCardInfo {
  key: string
  messageKey: string
  language?: string | null
  title?: string | null
  body?: string | null
  linkUrl?: string | null
  linkLabel?: string | null
}
