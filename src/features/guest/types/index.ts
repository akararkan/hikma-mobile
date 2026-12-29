/* =========================================================
   Guest mode: the shapes of the public API (docs/guest/BRIEF.md
   5.3 and 6). Every object is an ALLOW-LIST: the client reads
   only these fields and drops everything else it is sent, so a
   server that ever adds a field by mistake cannot reach a screen.
   ========================================================= */

export interface GuestAuthor {
  readonly id: string
  readonly username: string
  readonly displayName: string
  readonly avatarUrl: string | null
  readonly verified: boolean
}

export interface GuestMedia {
  readonly position: number
  readonly kind: 'image' | 'video' | 'other'
  readonly url: string
  readonly width: number | null
  readonly height: number | null
  readonly durationMs: number | null
  /** The cover picture (the API's `thumbnailUrl`); absolute-izing is done by the adapters (assetUrl). */
  readonly posterUrl: string | null
  /** The HLS master, when the server made one; `url` stays the progressive file. */
  readonly hlsUrl: string | null
}

/** A reel or a post (the same shape, `kind` tells which). */
export interface GuestPost {
  readonly id: string
  readonly kind: 'post' | 'reel'
  readonly caption: string
  readonly language: string | null
  readonly likeCount: number
  readonly commentCount: number
  readonly publishedAt: string | null
  readonly media: readonly GuestMedia[]
  readonly tags: readonly GuestTagRef[]
  readonly author: GuestAuthor
}

export interface GuestComment {
  readonly id: string
  readonly body: string
  readonly createdAt: string | null
  readonly author: GuestAuthor
}

/** The nine public profile fields, nothing else (packages/guest-core PUBLIC_PROFILE_KEYS). */
export interface GuestProfile {
  readonly id: string
  readonly username: string
  readonly displayName: string
  readonly avatarUrl: string | null
  readonly bio: string
  readonly verified: boolean
  readonly followersCount: number
  readonly followingCount: number
  readonly postsCount: number
}

export interface GuestPage<T> { readonly items: readonly T[]; readonly next: string | null }

/** A tag on a post. `tag` is the canonical key (the route and the watch signal); `displayName` is how it is written. */
export interface GuestTagRef { readonly tag: string; readonly displayName: string }
export interface GuestTag extends GuestTagRef { readonly postCount: number | null }
/** A tag page: its posts plus the tag's own header. */
export interface GuestTagPage extends GuestPage<GuestPost> { readonly tag: string; readonly displayName: string; readonly postCount: number | null }

/** Why a call did not give data. `not_available` is ONE state for hidden, removed, private and never-existed (same 404). */
export type GuestFailure =
  | { readonly kind: 'not_available' }
  | { readonly kind: 'rate_limited'; readonly retryAfterSec: number }
  | { readonly kind: 'offline' }
  | { readonly kind: 'failed'; readonly status: number }

export type GuestRes<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly failure: GuestFailure }

export interface PageArgs { readonly lang?: string; readonly cursor?: string | null; readonly limit?: number }

/** The public API as the guest screens use it (registered as `api.guest`). */
export interface GuestGateway {
  reels(args?: PageArgs): Promise<GuestRes<GuestPage<GuestPost>>>
  posts(args?: PageArgs): Promise<GuestRes<GuestPage<GuestPost>>>
  post(id: string): Promise<GuestRes<GuestPost>>
  comments(id: string, args?: PageArgs): Promise<GuestRes<GuestPage<GuestComment>>>
  profile(username: string): Promise<GuestRes<GuestProfile>>
  profilePosts(username: string, args?: PageArgs): Promise<GuestRes<GuestPage<GuestPost>>>
  popularPeople(args?: PageArgs): Promise<GuestRes<GuestPage<GuestAuthor>>>
  searchPeople(q: string, args?: PageArgs): Promise<GuestRes<GuestPage<GuestAuthor>>>
  searchTags(q: string, args?: PageArgs): Promise<GuestRes<GuestPage<GuestTag>>>
  trendingTags(args?: PageArgs): Promise<GuestRes<GuestPage<GuestTag>>>
  tag(tag: string, args?: PageArgs): Promise<GuestRes<GuestTagPage>>
}

declare module '@/shared/api/registry' {
  interface Gateways { guest: GuestGateway }
}
