/* =========================================================
   setFollow — the ONE follow / unfollow / cancel-request write
   every follow control goes through (profile, search, reels,
   feed suggestion rows, onboarding, reactors, suggestions).

   It speaks the private-accounts contract (backend
   docs/privacy/PRIVATE_ACCOUNTS.md §4): following a PRIVATE
   account creates a request, so the optimistic state is
   "Requested", never "Following"; withdrawing a pending request
   is DELETE /users/{id}/follow-request (DELETE /follow on an
   older server). The server's `updatedStatus` always wins, and
   the shared relationship cache (useSocialStatus) is updated so
   every screen showing this person agrees.

   On failure the cache is rolled back and the error rethrown —
   the caller decides what to say (a 404 means the account is
   gone; locked / blocked refusals carry copy worth showing).
   ========================================================= */
import { requestPushPrompt } from '@/features/notifications/lib/pushPromptBus'
import { api } from '@/shared/api'
import { requireAccount } from '@/shared/session/gatePort'
import { applySocialStatus, peekSocialStatus, type SocialStatus } from '@/features/profiles/components/useSocialStatus'
import { followUiOf, optimisticFollow, wasRequested, type FollowUi } from '@/features/profiles/components/followState'

const isOld = (e: any) => e?.status === 404 || e?.status === 405 || e?.httpStatus === 404 || e?.httpStatus === 405

export interface SetFollowOptions {
  /** What the caller already knows when the cache has nothing (list rows carry their own flag). */
  wasFollowing?: boolean
  /** Fires with the optimistic status before the request goes out. */
  onOptimistic?: (s: SocialStatus) => void
}

/**
 * next = true → follow (or request, on a private account).
 * next = false → unfollow, or withdraw the pending request when there is one.
 */
export async function setFollow(userId: string, next: boolean, opts: SetFollowOptions = {}): Promise<SocialStatus> {
  const id = String(userId)
  const cur = peekSocialStatus(id)
  /* THE GATE (docs/guest): a guest asking to follow gets the sign-up sheet and NOTHING is changed or sent. A member passes. */
  if (!requireAccount('follow', { kind: 'profile', id })) return (cur ?? { isFollowing: false, isRequested: false }) as SocialStatus
  const before = { isFollowing: cur ? cur.isFollowing : !!opts.wasFollowing, isRequested: !!cur?.isRequested }
  opts.onOptimistic?.(applySocialStatus(id, next ? optimisticFollow(cur?.accountPrivate) : { isFollowing: false, isRequested: false }))
  try {
    let res: any
    if (next) res = await api.users.follow(id)
    else if (before.isRequested) {
      try { await api.users.cancelFollowRequest(id) } catch (e) {
        if (!isOld(e)) throw e
        res = await api.users.unfollow(id)
      }
    } else res = await api.users.unfollow(id)
    const fallback = next
      ? (wasRequested(res) ? { isFollowing: false, isRequested: true } : { isFollowing: true, isRequested: false })
      : { isFollowing: false, isRequested: false }
    if (next) requestPushPrompt('first_follow')
    return applySocialStatus(id, { ...fallback, ...(res?.updatedStatus ?? {}) })
  } catch (e) {
    applySocialStatus(id, before)
    throw e
  }
}

/** The label a compact follow control shows for a FollowUi. */
export function followLabel(ui: FollowUi | null | undefined): string {
  return ui === 'following' ? 'Following' : ui === 'requested' ? 'Requested' : ui === 'follow_back' ? 'Follow back' : 'Follow'
}

export { followUiOf }
export type { FollowUi }
