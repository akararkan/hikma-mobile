/* =========================================================
   Feeds — query keys and TanStack Query hooks.

   `useFeed` is the cursor-paged personalised feed. The server's
   session id is held in a ref so every later page of ONE scroll
   carries it back, and a first page (open / pull-to-refresh / mode
   switch) starts a new session. Loading / refreshing / error come
   from `useApiInfinite`; `isOffline(feed)` tells a screen the fetch
   is parked waiting for a connection.

   Optimistic writes (snapshot in `onMutate`, rollback in `onError`,
   invalidate in `onSettled`):
     · `useReactToPost`  — like / typed reaction, counters patched in
       every cached copy of the post (shared with the posts feature);
     · `useFeedback`     — hide / show fewer removes the row from the
       cached pages immediately; rollback brings it back;
     · `useActivitySharing` — the privacy toggles flip in place.
   Reactions and feedback are 'offlineFirst' (fail fast offline and
   roll back); the settings write stays 'online' (paused, not lost).
   ========================================================= */
import React from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { api } from '@/shared/api'
import { useApiInfinite, useApiMutation, useApiQuery } from '@/shared/query/hooks'
import { isOffline, patchPostEverywhere } from '@/features/posts/hooks/queries'
import type { Likeable } from '@/features/posts/services/useCases'
import type {
  ActivitySharing, FeedbackKind, FeedbackScope, FeedI18n, MutedFriend, ReactorsPage, WhySeeingThis,
} from '../types'
import { loadFeedPage, pickReaction, sendFeedback, toggleLike, type FeedMode } from '../services/useCases'

export { isOffline }

/* ---------- keys ---------- */

export const feedKeys = {
  all: ['feed'] as const,
  scroll: (mode: FeedMode) => ['feed', 'scroll', mode] as const,
  newCount: (since: string) => ['feed', 'new-count', since] as const,
  why: (postId: string) => ['feed', 'why', postId] as const,
  reactors: (postId: string) => ['feed', 'reactors', postId] as const,
  comments: (postId: string, sort: string) => ['feed', 'comments', postId, sort] as const,
  activitySharing: () => ['feed', 'activity-sharing'] as const,
  muted: () => ['feed', 'muted-friends'] as const,
  i18n: (lang: string) => ['feed', 'i18n', lang] as const,
}

/* ---------- reads ---------- */

/** The paged feed for one mode. Rows stay in server order; pages are merged by the infinite query. */
export function useFeed(mode: FeedMode = 'for-you', { pageSize = 20, enabled = true }: { pageSize?: number; enabled?: boolean } = {}) {
  const session = React.useRef<string | null>(null)
  return useApiInfinite(
    feedKeys.scroll(mode),
    async (cursor, signal) => {
      if (!cursor) session.current = null
      const page = await loadFeedPage(api.feed, mode, { cursor, limit: pageSize, sessionId: session.current, signal })
      session.current = page.sessionId ?? session.current
      return { items: page.items, nextCursor: page.nextCursor }
    },
    { enabled },
  )
}

/** The "New posts" pill: polled lazily, only while a `since` is known. */
export function useNewPostsCount(since: string | null | undefined) {
  return useApiQuery<number>(
    feedKeys.newCount(String(since)),
    async () => Math.max(0, Number((await api.feed.newCount(since)).count) || 0),
    { enabled: !!since, staleTime: 15_000 },
  )
}

export function useWhySeeingThis(postId: string | null | undefined) {
  return useApiQuery<WhySeeingThis>(feedKeys.why(String(postId)), () => api.feed.why(String(postId)), { enabled: !!postId })
}

export function useReactors(postId: string | null | undefined, limit = 60) {
  return useApiQuery<ReactorsPage>(feedKeys.reactors(String(postId)), () => api.feed.reactors(String(postId), limit), { enabled: !!postId })
}

export function useActivitySharing() {
  return useApiQuery<ActivitySharing>(feedKeys.activitySharing(), () => api.feed.activitySharing())
}

export function useMutedFriends() {
  return useApiQuery<MutedFriend[]>(feedKeys.muted(), () => api.feed.mutedFriendActivity())
}

export function useFeedI18n(lang = 'en') {
  return useApiQuery<FeedI18n>(feedKeys.i18n(lang), () => api.feed.i18n(lang), { staleTime: 60 * 60_000 })
}

/* ---------- writes ---------- */

interface Rollback { rollback: () => void }

/** Remove every row of post `id` from the cached feed pages; returns the undo. */
function dropFromFeedPages(qc: ReturnType<typeof useQueryClient>, ids: Set<string>): () => void {
  const snapshot: [QueryKey, unknown][] = []
  for (const [key, data] of qc.getQueriesData<any>({ queryKey: feedKeys.all })) {
    if (!data || !Array.isArray(data.pages)) continue
    snapshot.push([key, data])
    qc.setQueryData(key, {
      ...data,
      pages: data.pages.map((pg: any) => ({ ...pg, items: (pg.items || []).filter((r: any) => !ids.has(String(r?.id))) })),
    })
  }
  return () => snapshot.forEach(([key, data]) => qc.setQueryData(key, data))
}

/**
 * Like (`type` omitted) or pick a typed reaction on a feed card. Optimistic
 * counters in every cached copy; rolled back on failure (429 included — the
 * caller reads `errorMessage` / the error to start its cooldown).
 */
export function useReactToPost() {
  const qc = useQueryClient()
  return useApiMutation<{ post: Likeable & { id: string }; type?: string }, boolean>(
    async ({ post, type }) => {
      const out = type ? await pickReaction(api.feed, post, type) : await toggleLike(api.feed, post)
      return !!out.settled.liked
    },
    {
      networkMode: 'offlineFirst',
      onMutate: async ({ post, type }): Promise<Rollback> => {
        await qc.cancelQueries({ queryKey: feedKeys.all })
        const same = !!type && post.liked && post.myReaction === type
        const liked = type ? !same : !post.liked
        return {
          rollback: patchPostEverywhere(qc, String(post.id), p => ({
            ...p, liked, myReaction: liked ? type || 'LIKE' : null,
            likes: Math.max(0, (p.likes || 0) + (!!p.liked === liked ? 0 : liked ? 1 : -1)),
          })),
        }
      },
      onError: (_e, _v, ctx) => (ctx as Rollback | undefined)?.rollback(),
      onSettled: (_d, _e, { post }) => { void qc.invalidateQueries({ queryKey: ['posts', 'detail', String(post.id)] }) },
    },
  )
}

/** "Show fewer" / "not interested" / hide — the row disappears at once; `undo` is on the result. */
export function useFeedback() {
  const qc = useQueryClient()
  return useApiMutation<{ postId: string; kind: FeedbackKind; scope?: FeedbackScope }, Awaited<ReturnType<typeof sendFeedback>>>(
    ({ postId, kind, scope }) => sendFeedback(api.feed, postId, kind, scope),
    {
      networkMode: 'offlineFirst',
      onMutate: async ({ postId }): Promise<Rollback> => {
        await qc.cancelQueries({ queryKey: feedKeys.all })
        return { rollback: dropFromFeedPages(qc, new Set([postId])) }
      },
      onError: (_e, _v, ctx) => (ctx as Rollback | undefined)?.rollback(),
    },
  )
}

/** Who may see my activity; the toggles flip in place and revert if the write fails. */
export function useUpdateActivitySharing() {
  const qc = useQueryClient()
  return useApiMutation<Partial<ActivitySharing>, ActivitySharing>(
    patch => api.feed.setActivitySharing(patch),
    {
      networkMode: 'online',
      onMutate: async (patch): Promise<{ previous?: ActivitySharing }> => {
        await qc.cancelQueries({ queryKey: feedKeys.activitySharing() })
        const previous = qc.getQueryData<ActivitySharing>(feedKeys.activitySharing())
        if (previous) qc.setQueryData(feedKeys.activitySharing(), { ...previous, ...patch })
        return { previous }
      },
      onError: (_e, _v, ctx) => {
        const previous = (ctx as { previous?: ActivitySharing } | undefined)?.previous
        if (previous) qc.setQueryData(feedKeys.activitySharing(), previous)
      },
      /* The server answers with the merged settings: adopt them as the truth. */
      onSuccess: data => { qc.setQueryData(feedKeys.activitySharing(), data) },
    },
  )
}

export function useMuteFriendActivity() {
  return useApiMutation<{ actorId: string; mute: boolean }, unknown>(
    ({ actorId, mute }) => (mute ? api.feed.muteFriendActivity(actorId) : api.feed.unmuteFriendActivity(actorId)),
    { invalidate: [feedKeys.muted()] },
  )
}
