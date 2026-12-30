/* =========================================================
   The Reels tab model: For you and Following.

   For you   the ranked engine (GET /reels/feed with a session and events: reactions,
             comments, watching, sharing). It can never be empty: when the engine answers
             an empty FIRST batch the same tab shows the newest reels (GET /reels/latest),
             see useReelFeed.
   Following only people you follow, newest first (GET /reels/following).

   "Latest" is no longer a tab (owner, 2026-12-30: "showing latest also" means For you
   falls back to it). It stays a valid OPEN SOURCE, so an old `?src=latest` deep link or a
   shared link still opens a newest-first list. A stored 'latest' preference means For you.

   Pure on purpose (no '@/' imports): node --test imports it directly.
   ========================================================= */

export type FeedTab = 'for-you' | 'following'

export const FEED_TAB_OPTIONS: readonly { value: FeedTab; label: string }[] = [
  { value: 'for-you', label: 'For you' },
  { value: 'following', label: 'Following' },
]

export const DEFAULT_FEED_TAB: FeedTab = 'for-you'

/** Any stored / typed value → one of the two tabs. Unknown, missing, `latest` (the retired tab) and
 *  `friends` all mean For you. */
export function normalizeFeedTab(value: unknown): FeedTab {
  return value === 'following' ? 'following' : 'for-you'
}

/** The feed kinds a reel viewer route may be opened with. */
export type ReelOpenSource = 'for-you' | 'latest' | 'following' | 'author' | 'sound' | 'watched' | 'none'

const OPEN_SOURCES: readonly ReelOpenSource[] = ['for-you', 'latest', 'following', 'author', 'sound', 'watched', 'none']

/** A `?src=` deep link → a source the app still offers. `friends` (retired), empty and unknown values mean For you;
 *  `latest` is kept so old links still open a newest-first list. */
export function normalizeReelSource(value: unknown): ReelOpenSource {
  return (OPEN_SOURCES as readonly unknown[]).includes(value) ? (value as ReelOpenSource) : 'for-you'
}

/** The For you tab falls back to the newest reels when the engine's FIRST batch comes back empty, or fails with a
 *  server answer (never for a lost connection: that is a retry state, and the newest reels would fail too). */
export function shouldFallBackToLatest(args: { first: boolean; count: number; error?: unknown }): boolean {
  if (!args.first) return false
  if (args.error === undefined) return args.count === 0
  const status = Number((args.error as any)?.status || 0)
  return status === 404 || status === 405 || status >= 500
}
