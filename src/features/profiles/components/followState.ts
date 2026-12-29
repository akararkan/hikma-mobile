/* =========================================================
   What a Follow control should say, from one relationship
   (backend docs/privacy/PRIVATE_ACCOUNTS.md §1.1). Import-free,
   so `node --test` can check the table.

   Booleans win over `followState`: an optimistic flip changes
   `isFollowing` / `isRequested` first and the server's state
   string arrives a moment later.
   ========================================================= */

export type FollowUi = 'self' | 'following' | 'requested' | 'follow_back' | 'follow'

export interface FollowLike {
  isFollowing?: boolean | null
  isRequested?: boolean | null
  followState?: string | null
}

export function followUiOf(s: FollowLike | null | undefined): FollowUi {
  const state = String(s?.followState || '').toUpperCase()
  if (state === 'SELF') return 'self'
  if (s?.isFollowing) return 'following'
  if (s?.isRequested) return 'requested'
  if (state === 'FOLLOWING' || state === 'MUTUAL') return 'following'
  if (state === 'REQUESTED') return 'requested'
  if (state === 'FOLLOWS_YOU') return 'follow_back'
  return 'follow'
}

/** The optimistic patch for tapping Follow: a private account gets a REQUEST, never a follow. */
export function optimisticFollow(accountPrivate: boolean | null | undefined): { isFollowing: boolean; isRequested: boolean } {
  return accountPrivate ? { isFollowing: false, isRequested: true } : { isFollowing: true, isRequested: false }
}

/** True when the server answered a follow by creating a request (private target). */
export function wasRequested(res: any): boolean {
  return String(res?.action || '').toUpperCase() === 'REQUESTED'
    || !!res?.updatedStatus?.isRequested
    || String(res?.updatedStatus?.followState || '').toUpperCase() === 'REQUESTED'
}

/** Whether a profile's content should be locked for this viewer. Unknown (older server) → not locked. */
export function contentLocked(s: { canViewContent?: boolean | null; accountPrivate?: boolean | null; isFollowing?: boolean | null } | null | undefined, isSelf: boolean): boolean {
  if (isSelf || !s) return false
  if (typeof s.canViewContent === 'boolean') return !s.canViewContent
  return s.accountPrivate === true && !s.isFollowing
}
