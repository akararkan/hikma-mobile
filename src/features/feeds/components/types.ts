/* =========================================================
   The view shapes the feed family renders.

   The api layer is JavaScript, so nothing it returns carries a
   type. These declarations mirror `src/shared/api/adapters.js` field
   for field — they are documentation with teeth, not a parallel
   model. When an adapter gains a field, add it here; when the
   two disagree, the adapter is right.
   ========================================================= */

export interface FeedAuthor {
  id: string
  full: string
  handle: string
  initials: string
  /** Deterministic fallback colour from the adapter's id hash. */
  avc: string
  profileImage: string | null
  verified: boolean
  role: string
  /** The account behind this byline has been deleted. Set by the adapter, from
   *  either shape the backend produces (adapters.js §authorFrom); renderers
   *  use it to stop offering a tap to a profile that answers 404. */
  deleted?: boolean
}

export interface FeedMedia {
  /** IMAGE | VIDEO | AUDIO | OTHER — the wire's own spelling. */
  type: string
  /** Absent on a VOICE_POST's synthetic AUDIO entry: there the playable file
   *  is `post.audioUrl`, and `media` carries only a label. */
  url?: string
  poster?: string | null
  label?: string
  /** A CSS-shaped '16/10' string. Parse it; never hand it to a RN style. */
  ratio?: string
  /** The author's alt text. Only the carousel table carries it — the inline
   *  `mediaUrls` list cannot — so it is present on album-sourced items only,
   *  and it is the accessibility label, not a caption. */
  alt?: string
  /** Clip length, same source and same caveat as `alt`. */
  durationSeconds?: number | null
  /** A CSS background shorthand, mirrored from the adapter's own output.
   *  Extract the url; never hand it to a RN style. */
  bg?: string
  /** Additive variant map from the media pipeline (`hls` = adaptive CMAF
   *  master, `preview` = short animated WebP, plus the rendition ladder) —
   *  urls, absolutised by the adapter. Null/absent on legacy media. */
  variants?: Record<string, string> | null
  /** Standard BlurHash placeholder (paint-before-bytes). Null/absent on
   *  legacy media. */
  blurhash?: string | null
  /** ThumbHash placeholder + average colour from the optimized-image pipeline (ACTIVE only); preferred over `blurhash`. */
  thumbhash?: string | null
  dominantColor?: string | null
  /** Pixel size of the displayed image as the server knows it — lets the
   *  frame take the right shape before any byte arrives. Null on legacy media. */
  width?: number | null
  height?: number | null
  /** The media asset's id (moderation status / appeal key). */
  assetId?: string | null
  /** The server has not approved this file yet: there is NO url to render. Show WithheldMedia. */
  withheld?: boolean
  /** Create-flow Part D — how the author framed it (all null on older media). */
  aspectRatio?: number | null
  fitMode?: string | null
  focal?: { x: number; y: number } | null
  durationMs?: number | null
  /** May it open full screen? The server's approved / pending / rejected; null → never (media viewer brief). */
  status?: string | null
}

/** FOLLOWING | SELF | EXPLORE | null — chrome only, never ordering. */
export type FeedSource = 'FOLLOWING' | 'SELF' | 'EXPLORE' | null

export interface PostView {
  kind?: 'POST'
  id: string
  author: string
  _author: FeedAuthor
  /** TEXT | EMBEDDED | REEL | VOICE_POST | REPOST */
  type: string
  visibility: string
  status: string
  time: string
  body: string
  /** Text moderation v2: shown behind a warning to others (`limited`); the author also gets `limitedNote`; `held` = under review. */
  limited?: boolean
  limitedNote?: boolean
  held?: boolean
  decisionId?: string | null
  location: string | null
  media: FeedMedia[]
  /** Create-flow Part D: the author's chosen layout (mode, frameMode, frameRatio). Null on older posts. */
  layout?: { mode?: string | null; frameMode?: string | null; frameRatio?: number | null; version?: number; arrangement?: string | null } | null
  videoUrl?: string | null
  /** Additive, REEL-only: the HLS master. `videoUrl` stays progressive MP4. */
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
  createdAt: string | null
  savedAt?: string | null
  savedCollectionName?: string | null
  /** Post actions (docs: post-actions DESIGN): all additive. Absent from an older server = the old behaviour. */
  /** ISO time of the last edit; the "Edited" label shows only when set. */
  editedAt?: string | null
  /** The optimistic-lock number the next PATCH sends as `If-Match: "<version>"`. */
  version?: number | string | null
  /** The server's verdict for THIS viewer: true for the owner only. Absent = compare the author id. */
  canEdit?: boolean
  tags?: string[]
  mentions?: unknown[]
  commentsOff?: boolean
  /** The row points at a post that is gone: the card says "This post is no longer available." */
  unavailable?: boolean
  source?: FeedSource
  rankScore?: number | null
  /** The viewer's own reaction type (LIKE | LOVE | INSIGHT | SUPPORT) when `liked`. */
  myReaction?: string | null
  /** Per-text-block direction and language, detected by the server. */
  dir?: 'rtl' | 'ltr' | string
  language?: string | null
  /** Why this story is here — set only by the personalised feed. */
  _story?: StoryMeta
}

/** What the personalised feed adds to a card (api/adapters.js §storyFrom). */
export interface StoryMeta {
  id: string
  /** ORIGINAL | FRIEND_LIKED | FRIEND_COMMENTED | … | RECOMMENDED | TRENDING | REELS_UNIT */
  type: string
  social: import('@/features/feeds/components/SocialContextBar').SocialContext | null
  featured: import('@/features/feeds/components/FeaturedComments').FeaturedCommentView[]
  reasons: string[]
  reactionTypes: string[]
  namedLikers: string[]
}

export interface ResearchFeedView {
  _story?: StoryMeta
  kind: 'RESEARCH'
  id: string
  author: string
  _author: FeedAuthor
  title: string
  /** A CSS background shorthand. Extract the url; never style with it. */
  cover: string
  hasCover: boolean
  time: string
  createdAt: string | null
  source?: FeedSource
  /* 2026-12-25 (adapters.entityCoverFrom / splitPreview) */
  excerpt?: string
  coverUrl?: string | null
  coverThumbhash?: string | null
  coverBlurhash?: string | null
  coverColor?: string | null
  coverRatio?: number | null
  views?: number
  comments?: number
  reactions?: number
}

export interface QuestionFeedView {
  _story?: StoryMeta
  kind: 'QUESTION'
  id: string
  author: string
  _author: FeedAuthor
  title: string
  time: string
  createdAt: string | null
  source?: FeedSource
  /* 2026-12-25: the question's approved cover (feed v2), the body excerpt and its counters */
  excerpt?: string
  coverUrl?: string | null
  coverThumbhash?: string | null
  coverBlurhash?: string | null
  coverColor?: string | null
  coverRatio?: number | null
  answers?: number
  views?: number
}

export type FeedItem = PostView | ResearchFeedView | QuestionFeedView

/** The synthetic rows the home list interleaves with real content. The
 *  discovery bands are the mobile shape of the web feed's right-hand rail:
 *  research, open questions and trending tags folded INTO the timeline. */
/** A "Suggested for you" strip; `strip` is which eight accounts of the list it shows (0 = the first). */
export interface PymkRow { kind: 'PYMK'; id: string; strip?: number }
/** The Reels carousel the server places in the feed (about one story in ten). */
export interface ReelsUnitRow { kind: 'REELS_UNIT'; id: string; reels: PostView[]; _story?: StoryMeta }
/* One interface per kind — a single interface with a union `kind` would
   defeat discriminated-union narrowing at the renderItem dispatch. */
export interface ResearchRailRow { kind: 'RESEARCH_RAIL'; id: string }
export interface QnaBandRow { kind: 'QNA_BAND'; id: string }
export interface TrendingRow { kind: 'TRENDING'; id: string }
export type BandRow = ResearchRailRow | QnaBandRow | TrendingRow
export interface NoteRow { kind: 'EMPTY_NOTE'; id: string }
export type FeedRow = FeedItem | PymkRow | ReelsUnitRow | BandRow | NoteRow

export interface SuggestionView {
  id: string
  candidateId: string
  _author: FeedAuthor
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
}

export interface CommentView {
  id: string
  author: string
  _author: FeedAuthor
  body: string
  time: string
  likes: number
  liked: boolean
  replyCount: number
  parentCommentId: string | null
  replyToCommentId: string | null
  replyToUserId: string | null
  _replyToHandle: string | null
  /** Carried by `commentFrom`; also set locally on our own edit and on
      COMMENT_EDITED. */
  edited?: boolean
  /** ISO stamp from the wire — the comments-paging cursor. */
  createdAt?: string | null
  /** One inline image or clip (engagement.md §3.1). `mediaType` is absent on
   *  replies, and `mediaThumbnailUrl` only ever arrives on an SSE frame. */
  mediaUrl?: string | null
  mediaType?: string | null
  mediaThumbnailUrl?: string | null
  /* Client-only: never carried by the wire. */
  pending?: boolean
  failed?: boolean
  status?: string
}

/** `postFromFeedItem` hands back web-shaped '16/10' strings. */
export function ratioOf(raw: string | null | undefined, fallback: number): number {
  if (!raw) return fallback
  const [w, h] = String(raw).split('/').map(Number)
  return w > 0 && h > 0 ? w / h : fallback
}

/** `researchFromFeedItem.cover` is `center/cover no-repeat url("…")`. */
export function coverUrlOf(cover: string | null | undefined): string | null {
  const m = /url\("([^"]+)"\)/.exec(String(cover || ''))
  return m ? m[1] : null
}
