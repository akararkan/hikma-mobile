/* =========================================================
   Profiles — query keys + hooks.

   The follow toggle is OPTIMISTIC: `onMutate` flips the cached
   social-status (and nudges the follower count), `onError` restores
   the snapshot, `onSuccess` adopts the server's `updatedStatus`, and
   the dependent reads (stats, lists) are invalidated.

   Network policy: follow/unfollow keep the default 'online' mode, so
   offline taps stay applied and replay on reconnect; profile edits
   use 'always' so a failed save is reported, not parked.
   ========================================================= */
import { useQueryClient } from '@tanstack/react-query'
import { api } from '@/shared/api'
import { useApiInfinite, useApiMutation, useApiQuery } from '@/shared/query/hooks'
import type { FollowSuggestion, SocialStatus, User, UserId, UserStats } from '../types'
import { normalizeSocialStatus, predictFollow } from '../services/useCases'

const idPart = (id: UserId) => (id == null ? '' : String(id))

export const profileKeys = {
  all: ['profiles'] as const,
  user: (id: UserId) => ['profiles', 'user', idPart(id)] as const,
  profile: (id: UserId) => ['profiles', 'profile', idPart(id)] as const,
  me: () => ['profiles', 'me'] as const,
  stats: (id: UserId) => ['profiles', 'stats', idPart(id)] as const,
  social: (id: UserId) => ['profiles', 'social', idPart(id)] as const,
  followers: (id: UserId) => ['profiles', 'followers', idPart(id)] as const,
  following: (id: UserId) => ['profiles', 'following', idPart(id)] as const,
  suggestions: () => ['profiles', 'suggestions'] as const,
  whoToFollow: () => ['profiles', 'who-to-follow'] as const,
  closeFriends: () => ['profiles', 'close-friends'] as const,
  search: (q: string) => ['profiles', 'search', q] as const,
}

/* ---------- reads ---------- */

export function useUser(id: UserId) {
  return useApiQuery<User | null>(profileKeys.user(id), () => api.users.get(id), { enabled: !!id })
}

export function useProfile(id: UserId) {
  return useApiQuery<User | null>(profileKeys.profile(id), () => api.users.profile(id), { enabled: !!id })
}

/** The owner view (private links/contacts, real profileViews). */
export function useMyProfile() {
  return useApiQuery<User | null>(profileKeys.me(), () => api.users.meProfile())
}

export function useUserStats(id: UserId) {
  return useApiQuery<UserStats>(profileKeys.stats(id), () => api.users.stats(id), { enabled: !!id })
}

/** The viewer→target relationship. Disabled for anonymous viewers (the endpoint 401s by design). */
export function useSocialStatusQuery(id: UserId, options: { signedIn?: boolean } = {}) {
  const { signedIn = true } = options
  return useApiQuery<SocialStatus>(
    profileKeys.social(id),
    async () => normalizeSocialStatus(await api.users.socialStatus(id)),
    { enabled: !!id && signedIn },
  )
}

export function useFollowers(id: UserId, size = 20) {
  return useApiInfinite<User>(profileKeys.followers(id), async (cursor, signal) => {
    const page = cursor ? Number(cursor) : 0
    const res = await api.users.followers(id, { page, size, signal })
    return { items: res.items, nextCursor: res.hasMore ? String(page + 1) : null }
  }, { enabled: !!id })
}

export function useFollowing(id: UserId, size = 20) {
  return useApiInfinite<User>(profileKeys.following(id), async (cursor, signal) => {
    const page = cursor ? Number(cursor) : 0
    const res = await api.users.following(id, { page, size, signal })
    return { items: res.items, nextCursor: res.hasMore ? String(page + 1) : null }
  }, { enabled: !!id })
}

export function useSuggestions(limit = 20) {
  return useApiQuery<FollowSuggestion[]>(profileKeys.suggestions(), () => api.users.suggestions({ limit }))
}

export function useCloseFriends() {
  return useApiQuery<User[]>(profileKeys.closeFriends(), () => api.closeFriends.list())
}

/** People picker. Pass the DEBOUNCED query; a blank one stays disabled. */
export function usePeopleSearch(q: string) {
  const needle = q.trim()
  return useApiQuery(
    profileKeys.search(needle),
    signal => api.users.search(needle, { page: 0, size: 20, signal }),
    { enabled: needle.length > 0, staleTime: 60_000 },
  )
}

/* ---------- writes ---------- */

/** Optimistic follow/unfollow. `run({ userId, follow })` rejects on failure (after rolling back). */
export function useFollowMutation() {
  const qc = useQueryClient()
  return useApiMutation<{ userId: string; follow: boolean }, SocialStatus>(
    async ({ userId, follow }) => {
      const res = follow ? await api.users.follow(userId) : await api.users.unfollow(userId)
      return normalizeSocialStatus(res?.updatedStatus ?? { isFollowing: follow })
    },
    {
      onMutate: async ({ userId, follow }) => {
        const key = profileKeys.social(userId)
        await qc.cancelQueries({ queryKey: key })
        const previous = qc.getQueryData<SocialStatus>(key)
        qc.setQueryData<SocialStatus>(key, predictFollow(previous, follow))
        return { previous, key }
      },
      onError: (_e, { userId }, ctx) => {
        const c = ctx as { previous?: SocialStatus } | undefined
        qc.setQueryData(profileKeys.social(userId), c?.previous)
      },
      onSuccess: (status, { userId }) => {
        qc.setQueryData<SocialStatus>(profileKeys.social(userId), status)
      },
      onSettled: (_d, _e, { userId }) => {
        void qc.invalidateQueries({ queryKey: profileKeys.stats(userId) })
        void qc.invalidateQueries({ queryKey: ['profiles', 'following'] })
        void qc.invalidateQueries({ queryKey: profileKeys.suggestions() })
      },
    },
  )
}

/** Save profile fields (PATCH). On success the owner view and the public profile caches adopt the result. */
export function useUpdateProfile() {
  const qc = useQueryClient()
  return useApiMutation<Parameters<typeof api.users.updateProfile>[0], User | null>(
    body => api.users.updateProfile(body),
    {
      networkMode: 'always',
      onSuccess: user => {
        qc.setQueryData(profileKeys.me(), user)
        if (user?.id) qc.setQueryData(profileKeys.profile(user.id), user)
      },
    },
  )
}

/** Optimistic close-friends membership. The list is read straight from the cache, so it must
 *  have been loaded (`useCloseFriends`) — an add of an unseen user falls through to a refetch. */
export function useToggleCloseFriend() {
  const qc = useQueryClient()
  const key = profileKeys.closeFriends()
  return useApiMutation<{ user: Pick<User, 'id'> & Partial<User>; member: boolean }, unknown>(
    ({ user, member }) => (member ? api.closeFriends.add(user.id) : api.closeFriends.remove(user.id)),
    {
      onMutate: async ({ user, member }) => {
        await qc.cancelQueries({ queryKey: key })
        const previous = qc.getQueryData<User[]>(key)
        if (previous) {
          const without = previous.filter(u => u.id !== user.id)
          qc.setQueryData<User[]>(key, member ? [...without, user as User] : without)
        }
        return { previous }
      },
      onError: (_e, _v, ctx) => { qc.setQueryData(key, (ctx as { previous?: User[] } | undefined)?.previous) },
      onSettled: () => { void qc.invalidateQueries({ queryKey: key }) },
    },
  )
}
