/* =========================================================
   The Reels tab model — Latest and Following, and nothing else.

   The header used to offer four feeds (For You, Following, Friends,
   Latest). The owner asked for two. The Friends feed is gone (hook case,
   gateway, mock and endpoint client). The For You engine stays in useReelFeed
   for now — its state also feeds the pager's "caught up" plate — but nothing
   reaches it: a `?src=` deep link that names `for-you` or `friends` lands on
   Latest.

   Pure on purpose (no '@/' imports): node --test imports it directly.
   ========================================================= */

export type FeedTab = 'latest' | 'following'

export const FEED_TAB_OPTIONS: readonly { value: FeedTab; label: string }[] = [
  { value: 'latest', label: 'Latest' },
  { value: 'following', label: 'Following' },
]

export const DEFAULT_FEED_TAB: FeedTab = 'latest'

/** Any stored / typed value → one of the two tabs. Unknown, missing, `for-you`
 *  and `friends` all mean Latest. */
export function normalizeFeedTab(value: unknown): FeedTab {
  return value === 'following' ? 'following' : 'latest'
}

/** The feed kinds a reel viewer route may be opened with. */
export type ReelOpenSource = 'latest' | 'following' | 'author' | 'sound' | 'watched' | 'none'

const OPEN_SOURCES: readonly ReelOpenSource[] = ['latest', 'following', 'author', 'sound', 'watched', 'none']

/** A `?src=` deep link → a source the app still offers. `for-you`, `friends`,
 *  empty and unknown values fall back to Latest. */
export function normalizeReelSource(value: unknown): ReelOpenSource {
  return (OPEN_SOURCES as readonly unknown[]).includes(value) ? (value as ReelOpenSource) : 'latest'
}
