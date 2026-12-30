/* =========================================================
   Home tabs: For you and Following (owner, 2026-12-30).

   For you    the ranked pipeline (GET /feed/for-you): what you and the people you follow react to,
              comment on, watch and share, plus discovery.
   Following  the newest posts of the people you follow (GET /feed/following, chronological), the
              "latest" the owner asked for. The old "Latest" label is gone.

   Pure on purpose (no '@/' imports): node --test imports it directly (npm run test:feedtabs).
   ========================================================= */

export type HomeTab = 'for-you' | 'following'

export const HOME_TAB_OPTIONS: readonly { value: HomeTab; label: string }[] = [
  { value: 'for-you', label: 'For you' },
  { value: 'following', label: 'Following' },
]

export const DEFAULT_HOME_TAB: HomeTab = 'for-you'

/** The impression context the server learns from (FOR_YOU / FOLLOWING). */
export function surfaceOf(tab: HomeTab): 'FOR_YOU' | 'FOLLOWING' {
  return tab === 'following' ? 'FOLLOWING' : 'FOR_YOU'
}

/** A feed row the list can actually draw. The server composes the page; the client only drops what cannot render:
 *  nothing (a story the adapter could not read) and a Reels carousel with no reels (it draws nothing, so a page made
 *  only of those used to look like an empty feed). Every real post, paper and question is kept, in order. */
export function isDrawable(row: any): boolean {
  if (!row) return false
  if (row.kind === 'REELS_UNIT') return Array.isArray(row.reels) && row.reels.length > 0
  return true
}

export function drawableRows<T>(rows: readonly T[] | null | undefined): T[] {
  return (rows || []).filter(isDrawable)
}

/** Pages the fetcher may read in one go to find something to draw when a page held only undrawable rows but the
 *  server still has a cursor (every hidden / deleted / moderated candidate of one window can empty a page). */
export const MAX_EMPTY_PAGES = 3

export function shouldReadAnotherPage(args: { drawable: number; nextCursor: string | null | undefined; tries: number }): boolean {
  return args.drawable === 0 && !!args.nextCursor && args.tries < MAX_EMPTY_PAGES
}

export type EmptyKind = 'none' | 'quiet' | 'following' | 'degraded'

/** What an empty list should say. Never a blank list: a first page that came back degraded asks to retry, an empty
 *  For you is "quiet" (pull to refresh), an empty Following points at people to follow. */
export function emptyKindOf(args: { tab: HomeTab; count: number; loading: boolean; degraded: boolean }): EmptyKind {
  if (args.count > 0 || args.loading) return 'none'
  if (args.degraded) return 'degraded'
  return args.tab === 'following' ? 'following' : 'quiet'
}

export const EMPTY_COPY = {
  quiet: { title: 'Your feed is quiet', message: 'Pull down to refresh, or follow people to see more here.', action: 'Refresh' },
  following: {
    title: 'Nothing from people you follow yet',
    message: 'Follow people to fill this tab.',
    action: 'Find people',
  },
  degraded: { title: 'We couldn’t load your feed', action: 'Try again' },
} as const
