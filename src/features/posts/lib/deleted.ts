/* =========================================================
   Recently deleted: the small rules (pure; npm run test:postactions).

   A deleted post waits 30 days, then a job removes it for good. The list
   carries no text (the API omits it): a thumbnail, the type, when it was
   deleted and when it goes.
   ========================================================= */

export const DAY_MS = 86_400_000
/** Days a deleted post waits (BRIEF D4). */
export const KEEP_DAYS = 30

/** Whole days left before the purge, never negative; a missing date means the full window. */
export function daysLeft(purgeAfter: string | null | undefined, now: number = Date.now()): number {
  const at = purgeAfter ? Date.parse(purgeAfter) : NaN
  if (Number.isNaN(at)) return KEEP_DAYS
  return Math.max(0, Math.ceil((at - now) / DAY_MS))
}

/** The key of the type label for a row (a post type the app does not know reads just "Post"). */
export function typeKey(type: string | null | undefined): 'post.type.TEXT' | 'post.type.EMBEDDED' | 'post.type.REEL' | 'post.type.VOICE_POST' | 'post.type.REPOST' | 'post.type.other' {
  switch (String(type || '').toUpperCase()) {
    case 'TEXT': return 'post.type.TEXT'
    case 'EMBEDDED': case 'IMAGE': case 'VIDEO': return 'post.type.EMBEDDED'
    case 'REEL': return 'post.type.REEL'
    case 'VOICE_POST': case 'VOICE': return 'post.type.VOICE_POST'
    case 'REPOST': return 'post.type.REPOST'
    default: return 'post.type.other'
  }
}

export type RestoreOutcome = 'restored' | 'gone' | 'failed'

/** A restore that failed: 404 means the post was deleted forever (or purged), so it is simply not available any more
 *  and its row leaves the list; anything else is a failure the person can retry. */
export function restoreFailure(e: unknown): 'gone' | 'failed' {
  return Number((e as any)?.status || 0) === 404 ? 'gone' : 'failed'
}

/** An older server has no Recently deleted: 404 (or 405) on the list means "hide the feature", never an error screen. */
export function featureMissing(e: unknown): boolean {
  const s = Number((e as any)?.status || 0)
  return s === 404 || s === 405
}
