/* =========================================================
   Posts — gateway contract (`posts`).

   Typed from the HTTP driver (../services/posts.js) and the
   view adapters in shared/api/adapters.js. The domain types keep a
   trailing index signature on purpose: the adapters attach more
   fields than the app names today and screens read them
   dynamically; tightening that is a later pass. The named fields
   are the ones every call site can rely on.

   The same `Post` / `PostComment` shapes are reused by the feeds,
   reels and profiles features (types only — no runtime import).
   ========================================================= */

/** AuthorSummary → view author (adapters.authorFrom). */
export interface PostAuthor {
  id: string
  full: string
  handle: string
  initials: string
  /** Deterministic fallback colour from the adapter's id hash. */
  avc: string
  profileImage: string | null
  verified: boolean
  role: string
  /** The account behind this byline has been deleted. */
  deleted?: boolean
  [key: string]: any
}

export interface PostMedia {
  /** IMAGE | VIDEO | AUDIO | OTHER — the wire's own spelling. */
  type: string
  url?: string
  poster?: string | null
  label?: string
  /** A CSS-shaped '16/10' string. Parse it; never hand it to a RN style. */
  ratio?: string
  bg?: string
  alt?: string
  durationSeconds?: number | null
  variants?: Record<string, string> | null
  blurhash?: string | null
  /** ThumbHash + average colour from the optimized-image pipeline (ACTIVE only); preferred over `blurhash`. */
  thumbhash?: string | null
  dominantColor?: string | null
  width?: number | null
  height?: number | null
  assetId?: string | null
  /** The server has not approved this file yet: there is NO url to render. */
  withheld?: boolean
  [key: string]: any
}

/** FOLLOWING | SELF | EXPLORE | null — ranking chrome only, never ordering. */
export type PostSource = 'FOLLOWING' | 'SELF' | 'EXPLORE' | null

/** TEXT | EMBEDDED | REEL | VOICE_POST | REPOST (the wire spelling). */
export type PostType = 'TEXT' | 'EMBEDDED' | 'REEL' | 'VOICE_POST' | 'REPOST' | (string & {})

export type PostVisibility = 'PUBLIC' | 'FOLLOWERS' | 'ONLY_ME' | (string & {})

/** PostResponse / FeedItemResponse → view post. */
export interface Post {
  kind?: 'POST'
  id: string
  author: string
  _author: PostAuthor
  type: PostType
  visibility: PostVisibility
  /** PUBLISHED | PENDING_REVIEW | … — carried through from the wire. */
  status: string
  time: string
  body: string
  location: string | null
  media: PostMedia[]
  videoUrl?: string | null
  videoHlsUrl?: string | null
  audioUrl?: string | null
  soundUrl?: string | null
  soundName?: string
  overlayUrl?: string | null
  voiceoverUrl?: string | null
  sharedPostId?: string | null
  likes: number
  comments: number
  shares: number
  views: number
  saves: number
  liked: boolean
  saved: boolean
  /** Raw ISO instant — drives cursor pagination. */
  createdAt: string | null
  savedAt?: string | null
  savedCollectionName?: string | null
  source?: PostSource
  rankScore?: number | null
  /** The viewer's own reaction type (LIKE | LOVE | INSIGHT | SUPPORT) when `liked`. */
  myReaction?: string | null
  commentPreview?: any[]
  [key: string]: any
}

/** Light research card inside the mixed feed (adapters.researchFromFeedItem). */
export interface ResearchFeedItem {
  kind: 'RESEARCH'
  id: string
  author: string
  _author: PostAuthor
  title: string
  cover: string
  hasCover: boolean
  time: string
  createdAt: string | null
  source?: PostSource
  rankScore?: number | null
  [key: string]: any
}

/** Light Q&A card inside the mixed feed (adapters.questionFromFeedItem). */
export interface QuestionFeedItem {
  kind: 'QUESTION'
  id: string
  author: string
  _author: PostAuthor
  title: string
  time: string
  createdAt: string | null
  source?: PostSource
  rankScore?: number | null
  [key: string]: any
}

/** One row of the mixed home stream — branch on `kind`. */
export type MixedFeedItem = Post | ResearchFeedItem | QuestionFeedItem

/** CommentResponse / ReplyResponse → view comment. */
export interface PostComment {
  id: string
  author: string
  _author: PostAuthor
  body: string
  time: string
  likes: number
  liked: boolean
  replyCount: number
  parentCommentId: string | null
  replyToCommentId: string | null
  replyToUserId: string | null
  _replyToHandle: string | null
  edited?: boolean
  mediaUrl?: string | null
  mediaType?: string | null
  mediaThumbnailUrl?: string | null
  /** Raw ISO stamp — IS the comments cursor. */
  createdAt?: string | null
  [key: string]: any
}

/** "People you may know" — `suggestionsDetailed()` (identity hydrated). */
export interface PostSuggestion {
  id: string
  candidateId: string
  _author: PostAuthor
  full: string
  handle: string
  initials: string
  avc: string
  profileImage: string | null
  verified: boolean
  role: string
  score: number
  reason: string
  reasons: string[]
  computedAt: string | null
  time: string
  isFollowing: boolean
  [key: string]: any
}

/** Raw `friend_suggestions_by_user` row — `suggestions()` (debug / back-compat). */
export interface RawPostSuggestion {
  id: string
  candidateId: string
  userId: string | null
  score: number
  storedScore: number
  reason: string
  computedAt: string | null
  [key: string]: any
}

/** Raw `media_by_post` row. Deliberately NOT adapter-shaped (editing surface). */
export interface PostMediaRow {
  postId: string
  sortOrder: number
  mediaId: string
  mediaType: string
  url: string
  thumbnailUrl: string | null
  s3Key: string | null
  durationSeconds: number | null
  fileSizeBytes: number | null
  mimeType: string | null
  altText: string | null
  [key: string]: any
}

/** `{ liked }` answer of the reaction toggle. */
export interface ReactionToggleResult {
  liked: boolean
  [key: string]: any
}

/** `{ saved }` answer of the save toggle. */
export interface SaveToggleResult {
  saved: boolean
  [key: string]: any
}

/** ShareLinkInfo. */
export interface ShareLinkInfo {
  shortUrl: string
  canonicalUrl: string
  token: string
  shareCount: number
  [key: string]: any
}

/** A row of the share ledger. */
export interface ShareRecord {
  postId: string
  createdAt: string
  shareId: string
  sharerId: string
  caption: string | null
  [key: string]: any
}

/** `{userId, createdAt, postId}` tuple of the like history. */
export interface ReactionHistoryRow {
  userId: string
  postId: string
  createdAt: string
  [key: string]: any
}

export interface PostPageOptions {
  /** Last row's raw `createdAt` (or the server's own cursor), echoed verbatim. */
  cursor?: string | null
  pageSize?: number
  signal?: AbortSignal
}

export interface HomeFeedOptions extends PostPageOptions {
  /** Only put on the wire when given; the default stays the server's. */
  ranked?: boolean
}

export interface LegacyFeedOptions extends HomeFeedOptions {
  /** Wins over `pageSize` (the server reads `limit > 0 ? limit : pageSize`). */
  limit?: number
}

export interface HomeFeedPage {
  items: MixedFeedItem[]
  /** Authoritative — null = end of feed. */
  nextCursor: string | null
  ranked: boolean
}

/** One row of Recently deleted: no text, by design. */
export interface DeletedPostRow {
  id: string
  type: string
  thumbnailUrl: string | null
  deletedAt: string | null
  purgeAfter: string | null
}

/** Body of `POST /posts` (JSON path) / `PATCH /posts/{id}`. */
export interface PostCommand {
  postType?: PostType
  visibility?: PostVisibility
  textContent?: string
  locationName?: string | null
  locationLat?: number | null
  locationLng?: number | null
  sharedPostId?: string | null
  soundId?: string | null
  audioTrackUrl?: string | null
  audioTrackName?: string | null
  mediaUrls?: string[]
  mediaTypes?: string[]
  tags?: string[]
  [key: string]: any
}

/** PATCH /posts/{id}/layout body. Absent fields keep the stored value. */
export interface PostLayoutPatch {
  mode?: 'SINGLE' | 'CAROUSEL' | 'GRID' | 'MOSAIC'
  frameMode?: 'FIRST' | 'TALLEST' | 'SQUARE' | 'LANDSCAPE'
  /** GRID / MOSAIC only: COLUMNS | ROWS, or AUTO for the automatic arrangement. */
  arrangement?: 'COLUMNS' | 'ROWS' | 'AUTO'
  items?: { position: number; fitMode?: 'FIT' | 'FILL' | 'EXPAND' | 'PAN'; focal?: { x: number; y: number }; altText?: string | null }[]
}

export interface PostUploadOptions {
  /** 0..1 — switches the driver to the XHR path. */
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
  headers?: Record<string, string>
  [key: string]: any
}

export interface CommentDraft {
  text: string
  mediaUrl?: string | null
  mediaType?: string | null
}

export interface ReplyDraft {
  text: string
  mediaUrl?: string | null
}

export interface RepliesOptions {
  pageSize?: number
  signal?: AbortSignal
}

export interface SuggestionOptions {
  limit?: number
  signal?: AbortSignal
}

export interface NewPostMediaRow {
  sortOrder?: number
  mediaType?: string
  url?: string
  thumbnailUrl?: string | null
  s3Key?: string | null
  durationSeconds?: number | null
  fileSizeBytes?: number | null
  mimeType?: string | null
  altText?: string | null
}

/** The ordered `media_by_post` carousel (post/media.md). */
export interface PostMediaGateway {
  list(postId: string): Promise<PostMediaRow[]>
  add(postId: string, row?: NewPostMediaRow): Promise<PostMediaRow>
  /** Replace the WHOLE carousel; `[]` clears it. Returns the fresh ordered list. */
  replaceAll(postId: string, rows?: PostMediaRow[]): Promise<PostMediaRow[]>
  /** `sortOrder` is part of the primary key — required. Idempotent. */
  remove(postId: string, mediaId: string, sortOrder: number): Promise<void>
}

export interface PostsGateway {
  /* ---- home feed ---- */
  /** GET /posts/feed — legacy bare array (mixed POST | RESEARCH | QUESTION). */
  feed(opts?: LegacyFeedOptions): Promise<MixedFeedItem[]>
  /** GET /posts/feed/home — items + authoritative `nextCursor`. */
  home(opts?: HomeFeedOptions): Promise<HomeFeedPage>
  byAuthor(authorId: string, opts?: PostPageOptions): Promise<Post[]>

  /* ---- single post ---- */
  get(id: string): Promise<Post>
  create(command: PostCommand): Promise<Post>
  createMultipart(formData: FormData, opts?: PostUploadOptions): Promise<Post>
  /** `opts.version` is sent as `If-Match: "<version>"`; 409 VERSION_CONFLICT when the post changed elsewhere. */
  edit(id: string, command: PostCommand, opts?: { version?: number | string | null }): Promise<Post>
  /** Remove ONE photo (never the last). */
  removeMedia(id: string, mediaId: string, opts?: { version?: number | string | null }): Promise<Post>
  /** PATCH /posts/{id}/layout — how several pictures sit in the feed (owner only). */
  editLayout(id: string, patch: PostLayoutPatch, opts?: { version?: number | string | null }): Promise<Post>
  editSettings(id: string, patch: Record<string, unknown>, opts?: { version?: number | string | null }): Promise<Post>
  /** Soft delete: 204, idempotent; the post waits 30 days in Recently deleted. */
  remove(id: string): Promise<void>
  /** Undo / Restore. 404 after the purge. */
  restore(id: string): Promise<Post>
  /** Recently deleted (owner only). A 404 here means an older server: hide the feature. */
  deleted: {
    list(opts?: { cursor?: string | null; limit?: number; signal?: AbortSignal }): Promise<{ items: DeletedPostRow[]; nextCursor: string | null }>
    purge(id: string): Promise<void>
  }
  media: PostMediaGateway

  /* ---- reactions (single LIKE, toggle) ---- */
  toggleReaction(id: string): Promise<ReactionToggleResult>
  unreact(id: string): Promise<void>
  reactedByMe(id: string): Promise<any>
  reactionHistory(userId: string, pageSize?: number): Promise<ReactionHistoryRow[]>

  /* ---- comments & replies ---- */
  /** `sort` (relevant | newest | oldest) switches to offset paging (`offset` = rows already shown);
   *  without it the legacy oldest-first cursor page is returned. */
  comments(postId: string, opts?: PostPageOptions & { sort?: 'relevant' | 'newest' | 'oldest'; offset?: number }): Promise<PostComment[]>
  /** Sorted, filtered page with the server's opaque cursor (docs/fixes/BRIEF.md §6). */
  commentPage(postId: string, opts?: { sort?: 'relevant' | 'newest' | 'oldest'; scope?: string; limit?: number; cursor?: string | null; signal?: AbortSignal }): Promise<{ pinned: PostComment[]; items: PostComment[]; nextCursor: string | null; hasMore: boolean }>
  addComment(postId: string, draft: CommentDraft): Promise<PostComment>
  replies(commentId: string, opts?: RepliesOptions): Promise<PostComment[]>
  addReply(commentId: string, draft: ReplyDraft): Promise<PostComment>
  editComment(commentId: string, text: string): Promise<any>
  deleteComment(commentId: string): Promise<void>
  toggleCommentReaction(postId: string, commentId: string): Promise<any>
  unreactComment(postId: string, commentId: string): Promise<void>

  /* ---- saves / shares / views ---- */
  toggleSave(id: string, collection?: string | null): Promise<SaveToggleResult>
  unsave(id: string): Promise<void>
  savedByMe(id: string): Promise<any>
  savedPosts(userId: string, opts?: PostPageOptions): Promise<Post[]>
  share(id: string, caption?: string | null): Promise<ShareRecord>
  sharesList(id: string, pageSize?: number): Promise<ShareRecord[]>
  shareLink(id: string): Promise<ShareLinkInfo>
  recordShare(id: string, caption?: string | null): Promise<any>
  recordView(id: string): Promise<any>

  /* ---- people you may know ---- */
  suggestions(opts?: SuggestionOptions): Promise<RawPostSuggestion[]>
  suggestionsDetailed(opts?: SuggestionOptions): Promise<PostSuggestion[]>
  /** Permanent negative feedback — confirm before calling. */
  dismissSuggestion(candidateId: string): Promise<void>
  /** 202 Accepted — re-read after a beat. */
  recomputeSuggestions(): Promise<void>
}

declare module '@/shared/api/registry' {
  interface Gateways {
    posts: PostsGateway
  }
}
