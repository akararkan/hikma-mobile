/* =========================================================
   Profiles — use cases.

   Dependency-injected (gateway first) and React-free. Distilled from
   FollowButton / useSocialStatus / ProfileView, where the rules lived
   inline:

     1. Never trust `isFollowing` on a list row — the only source of
        truth is social-status, so the relationship is its own read.
     2. Adopt `res.updatedStatus` after a write instead of re-reading;
        it carries the authoritative flags AND both counts.
     3. Flip optimistically and roll back on failure. A 404 means the
        account is gone — report `gone` so the caller drops the row
        rather than toasting.
     4. The stat row degrades: a failed stats read must not blank the
        profile (null means unknown, never 0).
   ========================================================= */
import { errorText, isNotFound } from '@/shared/api/errors.js'
import type {
  CloseFriendsGateway, SocialStatus, SocialStatusDto, User, UserId, UsersGateway, UserStats,
  UpdateProfileBody,
} from '../types'

/* ---------- social status ---------- */

export function normalizeSocialStatus(raw: SocialStatusDto | null | undefined): SocialStatus {
  return {
    isFollowing: !!raw?.isFollowing,
    isBlocking: !!raw?.isBlocking,
    isRestricting: !!raw?.isRestricting,
    isBlockedByThem: !!raw?.isBlockedByThem,
    followerCount: typeof raw?.followerCount === 'number' ? raw.followerCount : null,
    followingCount: typeof raw?.followingCount === 'number' ? raw.followingCount : null,
  }
}

/** The prediction shown before the server answers: flip the flag and nudge the target's follower count. */
export function predictFollow(current: SocialStatus | null | undefined, follow: boolean): SocialStatus {
  const base = normalizeSocialStatus(current)
  if (base.isFollowing === follow) return base
  return {
    ...base,
    isFollowing: follow,
    followerCount: base.followerCount === null ? null : Math.max(0, base.followerCount + (follow ? 1 : -1)),
  }
}

export type FollowOutcome =
  | { ok: true; status: SocialStatus }
  /** `gone` — 404: the account is deleted or mid-deletion, drop the row quietly. */
  | { ok: false; gone: boolean; message: string; code: string; error: unknown; status: SocialStatus }

export interface FollowHooks {
  onOptimistic?: (next: SocialStatus) => void
  onRollback?: (previous: SocialStatus) => void
}

/** Follow or unfollow with optimistic flip + rollback. Never throws for API errors; the outcome says what happened.
 *  A locked profile (FOLLOW_PROFILE_LOCKED) or blocked relationship (FOLLOW_BLOCKED_RELATIONSHIP) surfaces its own copy in `message`. */
export async function setFollowing(
  gw: UsersGateway,
  userId: string,
  follow: boolean,
  current: SocialStatus | null | undefined,
  hooks: FollowHooks = {},
): Promise<FollowOutcome> {
  const previous = normalizeSocialStatus(current)
  const optimistic = predictFollow(previous, follow)
  hooks.onOptimistic?.(optimistic)
  try {
    const res = follow ? await gw.follow(userId) : await gw.unfollow(userId)
    /* Adopt the authoritative status; merge so a response that omits counts keeps the predicted ones. */
    const adopted = res?.updatedStatus
      ? { ...optimistic, ...normalizeSocialStatus(res.updatedStatus), ...keepCounts(optimistic, res.updatedStatus) }
      : optimistic
    return { ok: true, status: adopted }
  } catch (e: any) {
    hooks.onRollback?.(previous)
    return { ok: false, gone: isNotFound(e), message: errorText(e), code: String(e?.code || ''), error: e, status: previous }
  }
}

function keepCounts(predicted: SocialStatus, wire: SocialStatusDto): Partial<SocialStatus> {
  return {
    followerCount: typeof wire.followerCount === 'number' ? wire.followerCount : predicted.followerCount,
    followingCount: typeof wire.followingCount === 'number' ? wire.followingCount : predicted.followingCount,
  }
}

/** Toggle from whatever the current status says. */
export function toggleFollow(
  gw: UsersGateway,
  userId: string,
  current: SocialStatus | null | undefined,
  hooks?: FollowHooks,
): Promise<FollowOutcome> {
  return setFollowing(gw, userId, !normalizeSocialStatus(current).isFollowing, current, hooks)
}

/* ---------- profile bundle ---------- */

export interface ProfileBundle {
  user: User | null
  /** Null when the stat row could not be read at all (render the profile's own counters). */
  stats: UserStats | null
  /** Null for the owner, for anonymous viewers, or when the read failed. */
  status: SocialStatus | null
}

/** Everything a profile screen needs, in parallel. Only the profile read is load-bearing:
 *  stats and relationship failures degrade to null rather than failing the page. */
export async function loadProfileBundle(
  gw: UsersGateway,
  id: UserId,
  opts: { owner?: boolean; signedIn?: boolean } = {},
): Promise<ProfileBundle> {
  const { owner = false, signedIn = true } = opts
  const wantStatus = !owner && signedIn
  const [user, stats, status] = await Promise.allSettled([
    owner ? gw.meProfile() : gw.profile(id),
    gw.stats(id),
    wantStatus ? gw.socialStatus(id) : Promise.resolve(null),
  ])
  if (user.status === 'rejected') throw user.reason
  return {
    user: user.value,
    stats: stats.status === 'fulfilled' ? stats.value : null,
    status: status.status === 'fulfilled' && status.value ? normalizeSocialStatus(status.value) : null,
  }
}

/* ---------- profile edit ---------- */

const EDITABLE: [keyof User, keyof UpdateProfileBody][] = [
  ['displayName', 'displayName'], ['bio', 'profileBio'], ['selfDescriber', 'selfDescriber'],
  ['location', 'location'], ['academicTitle', 'academicTitle'], ['institution', 'institutionName'],
  ['website', 'websiteUrl'], ['isForHire', 'isForHire'],
  ['profileLocked', 'isProfileLocked'], ['contentLanguage', 'contentLanguage'],
]

/** Only the fields whose draft value differs from the current view user, in wire (PATCH) names. */
export function diffProfile(current: Partial<User> | null | undefined, draft: Partial<User>): UpdateProfileBody {
  const body: Record<string, any> = {}
  for (const [viewKey, wireKey] of EDITABLE) {
    if (!(viewKey in draft)) continue
    const next = draft[viewKey]
    const prev = current?.[viewKey]
    if (next !== prev && !(next == null && (prev == null || prev === ''))) body[wireKey] = next
  }
  return body
}

export type SaveProfileOutcome =
  | { status: 'unchanged' }
  | { status: 'saved'; user: User | null }
  | { status: 'invalid'; fieldErrors: Record<string, string>; message: string }
  | { status: 'failed'; message: string; error: unknown }

/** Save only what changed. A blank display name is refused locally; server field errors map back to form fields. */
export async function saveProfile(
  gw: UsersGateway,
  current: Partial<User> | null | undefined,
  draft: Partial<User>,
): Promise<SaveProfileOutcome> {
  if ('displayName' in draft && !String(draft.displayName ?? '').trim()) {
    return { status: 'invalid', fieldErrors: { displayName: 'Display name is required.' }, message: 'Display name is required.' }
  }
  const body = diffProfile(current, draft)
  if (!Object.keys(body).length) return { status: 'unchanged' }
  try {
    return { status: 'saved', user: await gw.updateProfile(body) }
  } catch (e: any) {
    const fieldErrors: Record<string, string> = {}
    for (const fe of e?.fieldErrors || []) if (fe?.field && fe?.message && !fieldErrors[fe.field]) fieldErrors[fe.field] = fe.message
    if (Object.keys(fieldErrors).length) return { status: 'invalid', fieldErrors, message: errorText(e) }
    return { status: 'failed', message: errorText(e), error: e }
  }
}

/* ---------- people search + close friends ---------- */

/** Debounced-picker friendly: trims, ignores a blank query unless `allowEmpty`, and forwards the abort signal. */
export async function searchPeople(
  gw: UsersGateway,
  q: string,
  opts: { page?: number; size?: number; signal?: AbortSignal; allowEmpty?: boolean } = {},
) {
  const { allowEmpty = false, ...rest } = opts
  const needle = (q || '').trim()
  if (!needle && !allowEmpty) return { items: [] as User[], total: 0, hasMore: false }
  return gw.search(needle, { page: 0, size: 20, ...rest })
}

/** Add or remove a close friend. Idempotent on both sides; resolves with the new membership. */
export async function setCloseFriend(gw: CloseFriendsGateway, userId: string, member: boolean): Promise<boolean> {
  if (member) await gw.add(userId)
  else await gw.remove(userId)
  return member
}
