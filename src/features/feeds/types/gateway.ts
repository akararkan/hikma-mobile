/* =========================================================
   Feeds — gateway contract (`feed`, the personalised feed v2).

   Typed from ../services/feed.js and the `storyFrom` adapter.
   Rows reuse the posts feature's view types (types only). Wire
   answers that no adapter touches are declared as small interfaces
   with an index signature: the server adds fields faster than the
   app names them.
   ========================================================= */
import type { Post, PostComment, MixedFeedItem } from '@/features/posts/types'

/** Why a story is in the feed — `storyFrom`'s `_story` block. */
export interface FeedStoryMeta {
  id: string
  /** ORIGINAL | FRIEND_LIKED | FRIEND_COMMENTED | … | RECOMMENDED | TRENDING | REELS_UNIT */
  type: string
  social: FeedSocialContext | null
  featured: FeaturedComment[]
  reasons: string[]
  reactionTypes: string[]
  namedLikers: string[]
  [key: string]: any
}

export interface FeedActor {
  id: string
  name: string
  avatar: string | null
  relationship: string | null
}

export interface FeedSocialContext {
  action: string | null
  /** HEADER | FOOTER */
  placement: string
  actors: FeedActor[]
  total: number
  headline: { key: string; params: Record<string, any> } | null
  [key: string]: any
}

export interface FeaturedComment {
  id: string
  author: FeedActor
  text: string
  createdAt: string | null
  time: string
  social: boolean
  reason: string | null
  dir: string
  likes: number
  replies: number
}

/** The Reels carousel the server places in the feed. */
export interface FeedReelsUnit {
  kind: 'REELS_UNIT'
  id: string
  reels: Post[]
  _story?: { id: string; type: 'REELS_UNIT' }
  [key: string]: any
}

/** A row the feed renders in order received — post / research / question / reels unit. */
export type FeedEntry = MixedFeedItem | FeedReelsUnit

export interface FeedPage {
  items: FeedEntry[]
  /** Opaque and authoritative. null = the end. */
  nextCursor: string | null
  /** Hand back with every page of one scroll; omit on pull-to-refresh. */
  sessionId: string | null
  allCaughtUp: boolean
  degraded: boolean
}

export interface FeedPageOptions {
  cursor?: string | null
  limit?: number
  sessionId?: string | null
  signal?: AbortSignal
}

export interface FollowingFeedOptions extends FeedPageOptions {
  /** Rank the same chronological window instead of strict "Latest". */
  top?: boolean
}

export type TrendingScope = 'global' | 'region' | 'topic' | 'community'

export interface TrendingFeedOptions {
  cursor?: string | null
  limit?: number
  scope?: TrendingScope | (string & {})
  scopeId?: string
  signal?: AbortSignal
}

export interface SimpleFeedOptions {
  cursor?: string | null
  limit?: number
  signal?: AbortSignal
}

export interface NewCountResult {
  count?: number
  [key: string]: any
}

export type ImpressionSurface = 'FOR_YOU' | 'FOLLOWING' | 'FRIENDS' | (string & {})

export interface ImpressionEvent {
  eventId: string
  postId: string
  position: number
  visibleMs: number
  visiblePct: number
  [key: string]: any
}

export interface ImpressionsRequest {
  requestId?: string | null
  surface?: ImpressionSurface
  events: ImpressionEvent[]
}

export type FeedbackKind = 'HIDE' | 'NOT_INTERESTED' | 'SHOW_FEWER' | 'MORE_LIKE_THIS' | (string & {})
export type FeedbackScope = 'POST' | 'AUTHOR' | 'TOPIC' | (string & {})

export interface FeedbackRequest {
  postId: string
  kind: FeedbackKind
  scope?: FeedbackScope
  reason?: string
  surface?: ImpressionSurface
  /** The item's type when it is not a post (research paper, question). */
  contentType?: 'POST' | 'RESEARCH' | 'QUESTION'
}

export interface FeedbackResult {
  feedbackId: string
  [key: string]: any
}

/** `GET /posts/{id}/why-seeing-this`. */
export interface WhySeeingThis {
  reasons: { code: string; i18nKey: string; params?: Record<string, any> }[]
  controls: { id: string; i18nKey: string; params?: Record<string, any> }[]
  [key: string]: any
}

export interface Reactor {
  userId: string
  displayName: string
  avatarUrl: string | null
  /** LIKE | LOVE | INSIGHT | SUPPORT */
  reaction: string
  /** FOLLOWING | FOLLOWER | MUTUAL | … */
  relationship?: string | null
  viewerFollows?: boolean
  [key: string]: any
}

export interface ReactorsPage {
  items: Reactor[]
  total?: number
  [key: string]: any
}

/** `{ reacted }` answer of the idempotent like / unlike. */
export interface LikeResult {
  reacted: boolean
  [key: string]: any
}

export type ReactionType = 'LIKE' | 'LOVE' | 'INSIGHT' | 'SUPPORT' | (string & {})
export type CommentSort = 'relevant' | 'newest' | 'oldest'

export interface FeedCommentsOptions {
  sort?: CommentSort
  offset?: number
  pageSize?: number
}

export type ActivityAudience = 'EVERYONE' | 'FOLLOWERS' | 'MUTUALS' | 'NOBODY'

export interface ActivitySharing {
  shareActivityWith: ActivityAudience
  shareLikes: boolean
  shareComments: boolean
  shareShares: boolean
  [key: string]: any
}

export interface MutedFriend {
  userId: string
  name?: string
  [key: string]: any
}

export interface FeedI18n {
  language: string
  needsNativeReview?: boolean
  strings: Record<string, string>
  [key: string]: any
}

export interface FeedGateway {
  /** followed posts, friend activity, interests, discovery, a Reels unit. */
  forYou(opts?: FeedPageOptions): Promise<FeedPage>
  /** Strict chronological ("Latest"); `top` ranks the same window. */
  following(opts?: FollowingFeedOptions): Promise<FeedPage>
  friends(opts?: FeedPageOptions): Promise<FeedPage>
  trending(opts?: TrendingFeedOptions): Promise<FeedPage>
  research(opts?: SimpleFeedOptions): Promise<FeedPage>
  questions(opts?: SimpleFeedOptions): Promise<FeedPage>
  /** Followed posts newer than `since` (ISO instant or feed cursor) — the "New posts" pill. */
  newCount(since?: string | null): Promise<NewCountResult>

  /* ---- what the viewer DOES to the feed ---- */
  impressions(req: ImpressionsRequest): Promise<any>
  feedback(req: FeedbackRequest): Promise<FeedbackResult>
  undoFeedback(feedbackId: string): Promise<void>
  muteFriendActivity(actorId: string): Promise<any>
  unmuteFriendActivity(actorId: string): Promise<void>
  mutedFriendActivity(): Promise<MutedFriend[]>

  /* ---- explanations and reactions ---- */
  why(postId: string, type?: 'POST' | 'RESEARCH' | 'QUESTION'): Promise<WhySeeingThis>
  reactors(postId: string, limit?: number): Promise<ReactorsPage>
  /** Idempotent: a duplicated request records one like. */
  like(postId: string): Promise<LikeResult>
  unlike(postId: string): Promise<LikeResult>
  react(postId: string, type: ReactionType): Promise<any>
  comments(postId: string, opts?: FeedCommentsOptions): Promise<PostComment[]>

  /* ---- who may see MY activity ---- */
  activitySharing(): Promise<ActivitySharing>
  /** Partial update; answers with the merged settings. */
  setActivitySharing(patch: Partial<ActivitySharing>): Promise<ActivitySharing>
  i18n(lang?: string): Promise<FeedI18n>
}

declare module '@/shared/api/registry' {
  interface Gateways {
    feed: FeedGateway
  }
}
