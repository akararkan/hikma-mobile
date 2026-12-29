/* =========================================================
   Reels — gateway contracts (`reels` + `sounds`).

   Typed from ../services/reels.js and sounds.js and the adapters
   `postFromFeedItem`, `reelCardFrom`, `soundFrom`. A reel IS a post
   (postType=REEL), so rows reuse the posts feature's `Post` view
   type. Domain types keep an index signature for the fields the
   adapters attach beyond the ones named here.
   ========================================================= */
import type { Post, PostAuthor, PostSource } from '@/features/posts/types'

/** A reel as the pager sees it — a `Post` with the reel extras of `reelCardFrom`. */
export interface Reel extends Post {
  /** Clip length (reel cards from the engine only). */
  durationMs?: number | null
  viewerFollows?: boolean
  _reel?: {
    social: any
    reasons: string[]
    language: string | null
  }
  source?: PostSource
}

/** Engine break nudge carried by `feedV2`. */
export interface ReelWellbeing {
  [key: string]: any
}

export interface ReelFeedPage {
  items: Reel[]
  /** Opaque and authoritative. */
  nextCursor: string | null
  /** Send back with every following request of one scroll. */
  sessionId: string | null
  batchId: string | null
  /** "No more good reels" — the end, not an error. */
  allCaughtUp: boolean
  wellbeing: ReelWellbeing | null
  prefetch: any[]
}

/** One watch-history entry (`reelViewFrom`). */
export interface WatchedReel {
  /** reelViewId — the DELETE key. */
  id: string
  /** The post id — the NAVIGATION key. */
  reelId: string
  watchedSeconds: number
  title: string
  mediaUrl: string | null
  thumb: string | null
  durationSeconds: number | null
  _author: PostAuthor
  time: string
  [key: string]: any
}

export interface WatchedPage {
  items: WatchedReel[]
  /** There is no real total on this wire. */
  total: number | null
  hasMore: boolean
  page: number
}

/** A raw watch observation (§14.11): only raw numbers, the server derives the rest. */
export interface ReelEvent {
  eventId: string
  type: string
  reelId?: string
  sessionId?: string | null
  feedRequestId?: string | null
  at?: string
  [key: string]: any
}

export interface ReelEventsResult {
  accepted?: number
  ignored?: number
  duplicates?: number
  [key: string]: any
}

export interface ReelsForYouOptions {
  pageSize?: number
}

export interface ReelsFeedV2Options {
  cursor?: string | null
  batch?: number
  sessionId?: string | null
  signal?: AbortSignal
}

export interface ReelsFollowingOptions {
  cursor?: string | null
  pageSize?: number
}

export interface ReelsByAuthorOptions {
  cursor?: string | null
  pageSize?: number
  signal?: AbortSignal
}

export interface ReelsLegacyFeedOptions {
  /** 'YYYY-MM-DD' (UTC); omit for today. */
  day?: string
  size?: number
  pageSize?: number
}

export interface WatchedOptions {
  page?: number
  size?: number
}

export interface ReelsGateway {
  /** Ranked discover feed (auth optional). */
  forYou(opts?: ReelsForYouOptions): Promise<Reel[]>
  /** The Reels engine — auth required (401 anonymous → fall back to forYou). */
  feedV2(opts?: ReelsFeedV2Options): Promise<ReelFeedPage>
  /** ≤50 raw events for ONE reel. 202 `{accepted, ignored, duplicates}`. */
  sendEvents(reelId: string, events: ReelEvent[] | Record<string, any>[]): Promise<ReelEventsResult>
  /** Frees the server-side session state. */
  endSession(sessionId: string): Promise<any>
  following(opts?: ReelsFollowingOptions): Promise<Reel[]>
  /** Everything, newest first, one cursor, the full visibility gate. Older server → 404/405 → `feed({day})`. */
  latest(opts?: { cursor?: string | null; limit?: number; signal?: AbortSignal }): Promise<{ items: Reel[]; nextCursor: string | null }>
  /** Only creators you follow, newest first, same gate and cursor. Older server → 404/405 → `following()`. */
  followingV2(opts?: { cursor?: string | null; limit?: number; signal?: AbortSignal }): Promise<{ items: Reel[]; nextCursor: string | null }>
  /** Read-only link (no share counted): `{ url, webUrl, appUrl }`. */
  link(reelId: string): Promise<{ url: string; webUrl?: string; appUrl?: string }>
  reportReasons(): Promise<{ code: string; i18nKey?: string }[]>
  /** Files a safety report AND hides the reel for the reporter; `canBlock` → offer to block the creator. */
  report(reelId: string, body: { reason: string; details?: string }): Promise<{ reportId?: string; reason?: string; hidden: boolean; canBlock: boolean; creatorId?: string }>
  byAuthor(authorId: string, opts?: ReelsByAuthorOptions): Promise<Reel[]>
  /** Legacy global day-bucketed discover. */
  feed(opts?: ReelsLegacyFeedOptions): Promise<Reel[]>
  /** Records a watch session; do NOT pair with `posts.recordView`. */
  recordWatch(postId: string, watchedSeconds?: number): Promise<any>
  watched(opts?: WatchedOptions): Promise<WatchedPage>
  deleteWatched(reelViewId: string): Promise<void>
  clearWatched(): Promise<void>

  /* ---- Reels viewer (backend docs/feed/REELS_VIEWER.md) — idempotent writes.
     Every one rejects with the server's error on an older backend (404/405), so
     callers fall back to the post endpoints. */
  /** A reel item (adapted like a feed card); `404 REEL_UNAVAILABLE` for hidden/deleted/blocked. */
  item(reelId: string): Promise<any>
  setLike(reelId: string, liked: boolean, idempotencyKey?: string): Promise<{ liked: boolean; likes: number }>
  setSave(reelId: string, saved: boolean, collection?: string): Promise<{ saved: boolean; saves: number }>
  setRepost(reelId: string, reposted: boolean): Promise<{ reposted: boolean; reposts: number }>
  share(reelId: string, body: ReelShareRequest): Promise<ReelShareResult>
  notInterested(reelId: string, scope?: 'REEL' | 'CREATOR'): Promise<{ feedbackId: string; scope: string }>
  insights(reelId: string): Promise<Record<string, any>>
  translate(reelId: string, to: string): Promise<{ text: string; from?: string; to?: string }>
  /** Creator-only edits (§8): caption, hideLikeCounts, permissions { comments: EVERYONE|FOLLOWERS|OFF, share, remix }. */
  update(reelId: string, body: Record<string, any>): Promise<any>
  /** DELETE /reels/{id} (post + the reel's own rows); falls back to the post delete on an older server. */
  remove(reelId: string): Promise<any>
  /** Pin to profile (max 3, `409 PIN_LIMIT`). */
  setPinned(reelId: string, pinned: boolean): Promise<void>
  /** Archived reels are visible only to their creator. */
  setArchived(reelId: string, archived: boolean): Promise<void>
  /** Batched viewer events (§9.3) — may mix reels. */
  sendViewerEvents(events: Record<string, any>[]): Promise<ReelEventsResult>

  /* ---- comments (contract §2 / v2 §H) ---- */
  comments(reelId: string, opts?: { sort?: 'top' | 'newest'; cursor?: string | null; limit?: number; signal?: AbortSignal }): Promise<ReelCommentsPage>
  addComment(reelId: string, body: { text: string; replyTo?: string }, idempotencyKey?: string): Promise<any>
  editComment(reelId: string, commentId: string, text: string): Promise<void>
  deleteComment(reelId: string, commentId: string): Promise<void>
  /** Creator only; one pinned comment per reel. */
  setCommentPinned(reelId: string, commentId: string, pinned: boolean): Promise<void>

  /* ---- v2 extras ---- */
  startDownload(reelId: string): Promise<ReelDownloadJob>
  downloadStatus(reelId: string): Promise<ReelDownloadJob>
  remix(reelId: string, body: ReelRemixRequest, idempotencyKey?: string): Promise<ReelRemixJob>
  remixStatus(remixId: string): Promise<ReelRemixJob>
  collections(): Promise<SavedCollection[]>
  createCollection(name: string): Promise<{ name: string; count: number }>
  renameCollection(name: string, next: string): Promise<any>
  deleteCollection(name: string, deleteItems?: boolean): Promise<void>
  moveToCollection(name: string, postId: string): Promise<any>
  /** Creator defaults for NEW reels (v2 §C); both default off. */
  creatorSettings(): Promise<ReelCreatorSettings>
  setCreatorSettings(body: Partial<ReelCreatorSettings>): Promise<ReelCreatorSettings>
}

export interface ReelCreatorSettings {
  allowDownload: boolean
  allowRemix: boolean
}

export interface ReelCommentsPage {
  items: any[]
  nextCursor: string | null
  pinnedCommentId: string | null
  commentsEnabled: boolean
  /** null when the server did not send a total. */
  count: number | null
}

export interface ReelDownloadJob {
  jobId?: string
  status: 'PENDING' | 'READY' | 'FAILED' | (string & {})
  url: string | null
  expiresAt?: string | null
  progress?: number | null
}

export interface ReelRemixRequest {
  mediaId: string
  audio: 'ORIGINAL' | 'MINE' | 'BOTH'
  caption?: string
}

export interface ReelRemixJob {
  remixId?: string
  status: 'PROCESSING' | 'READY' | 'FAILED' | (string & {})
  reelId: string | null
  error?: string | null
}

/** `name: null` is the default "All saved" bucket. */
export interface SavedCollection {
  name: string | null
  count: number
  coverUrl: string | null
  updatedAt: string | null
}

export interface ReelShareRequest {
  target: 'CHAT' | 'STORY' | 'LINK' | 'SYSTEM'
  conversationIds?: string[]
  note?: string
}

export interface ReelShareResult {
  shares: number
  link: string
  sent?: string[]
  failed?: string[]
}

/* ---------------------------------------------------------
   Sounds
   --------------------------------------------------------- */

/** SoundEntity → view row (`soundFrom`); one shape for search and browse. */
export interface Sound {
  id: string
  title: string
  artist: string
  artistName: string
  /** Absolute url. */
  audioUrl: string | null
  /** RELATIVE — what a post stores, never the absolutised one. */
  audioUrlRaw: string | null
  cover: string | null
  coverArtUrl: string | null
  duration: number | null
  durationSeconds: number | null
  category: string
  /** APPROVED on every searchable row. */
  status: string
  /** Only `/usage` carries the live counter — hydrated rows are null. */
  useCount: number | null
  uploaderId: string | null
  createdAt: string | null
  [key: string]: any
}

export type SoundCategory =
  | 'NASHEED' | 'QURAN_RECITATION' | 'LECTURE_CLIP' | 'NATURE' | 'ORIGINAL' | 'PLATFORM_MUSIC'
  | (string & {})

export interface SoundSearchOptions {
  category?: SoundCategory
  /** Clamped to 1..100. */
  limit?: number
}

export interface SoundBrowseOptions {
  cursor?: string | null
  pageSize?: number
}

/** `{soundId, createdAt, postId, authorId}` — a post that uses the sound. */
export interface SoundPostRow {
  soundId: string
  postId: string
  authorId: string
  createdAt: string
  [key: string]: any
}

export interface SoundUsage {
  soundId: string
  useCount: number
  [key: string]: any
}

/** Body of the (admin-only, deprecated) upload. */
export interface SoundUploadRequest {
  title?: string
  artistName?: string
  audioUrl?: string
  coverArtUrl?: string
  durationSeconds?: number
  category?: SoundCategory
  [key: string]: any
}

export interface SoundsGateway {
  /** null only when the wire answers an empty body (`soundFrom(null)`). */
  get(id: string): Promise<Sound | null>
  /** Blank `q` → `[]` (the endpoint's own contract). Relevance-ordered. */
  search(q: string, opts?: SoundSearchOptions): Promise<Sound[]>
  byCategory(category: SoundCategory, opts?: SoundBrowseOptions): Promise<Sound[]>
  posts(id: string, pageSize?: number): Promise<SoundPostRow[]>
  usage(id: string): Promise<SoundUsage>
  upload(req: SoundUploadRequest): Promise<any>
}

declare module '@/shared/api/registry' {
  interface Gateways {
    reels: ReelsGateway
    sounds: SoundsGateway
  }
}
