/* =========================================================
   Tag domain types + the contract for the `tags` gateway:
     tags      /api/v1/tags + /api/v1/hashtags  (trending, content, usage, autocomplete)
   (The topics / madhhabs vocabularies were removed on 2026-12-26.)
   ========================================================= */

/** Content scope filter of the tag endpoints. `*` (usage only) = per-scope breakdown. */
export type TagScope = 'ALL' | 'QUESTION' | 'RESEARCH' | 'POST' | 'REEL'

export interface TrendingTag { tag: string; usageCount: number; rank: number }
export interface TagSuggestion { tag: string; usageCount: number }

/** One row of the unified per-tag content feed (posts + reels + questions + research). */
export interface TagContentRow {
  id: string
  type: string
  contentType: string
  contentId: string
  authorId: string
  titlePreview: string
  createdAt: string | null
  time: string
}

export interface TagContentPage {
  tag: string
  items: TagContentRow[]
  /** Opaque — pass straight back, never decode. '' when exhausted. */
  nextCursor: string
  pageSize: number
}

/** `scope` mode fills scope/usageCount; `scope: '*'` fills `scopes`. */
export interface TagUsage {
  tag: string
  scope?: string
  usageCount?: number
  scopes?: Record<string, number>
}

/** Light post occurrence row from the posts-only hashtag surface. */
export interface HashtagPostRow {
  id: string
  postId: string
  hashtag: string
  authorId: string | null
  titlePreview: string
  mediaUrl: string | null
  /** The keyset cursor for the next page. */
  createdAt: string | null
  time: string
}

export interface TagsGateway {
  trending(opts?: { scope?: TagScope | string; limit?: number }): Promise<TrendingTag[]>
  content(tag: string, opts?: { cursor?: string | null; pageSize?: number }): Promise<TagContentPage>
  usage(tag: string, opts?: { scope?: TagScope | '*' | string }): Promise<TagUsage>
  hashtagPosts(tag: string, opts?: { cursor?: string | null; pageSize?: number }): Promise<HashtagPostRow[]>
  hashtagUsage(tag: string): Promise<{ tag: string; postCount: number }>
  /** Prefix autocomplete over the whole catalogue. Blank prefix → []. */
  search(opts?: { prefix?: string; scope?: TagScope | string; limit?: number }): Promise<TagSuggestion[]>
}

declare module '@/shared/api/registry' {
  interface Gateways {
    tags: TagsGateway
  }
}
