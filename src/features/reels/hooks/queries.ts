/* =========================================================
   Reels — query keys and TanStack Query hooks.

   `useReelEngineFeed` pages the personalised engine: the session id
   lives in a ref so every batch of one scroll carries it, and a
   first page starts a new session (the use case owns that rule).
   `isOffline(result)` tells a screen a fetch is parked waiting for a
   connection. Liking a reel is the posts feature's optimistic
   `useToggleReaction` (it patches cached `['reels', …]` rows too).

   Writes here:
     · `useRemoveWatched` / `useClearWatched` — OPTIMISTIC: the
       history page is edited in the cache first, restored on error,
       invalidated when settled. 'offlineFirst', so an offline tap
       rolls back instead of hanging.
     · `useRecordWatch` — fire-and-forget history write, no retries
       (the endpoint is not deduped), 'offlineFirst'.
   ========================================================= */
import React from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '@/shared/api'
import { useApiInfinite, useApiMutation, useApiQuery } from '@/shared/query/hooks'
import { isOffline } from '@/features/posts/hooks/queries'
import type { Reel, Sound, SoundCategory, SoundUsage, WatchedPage } from '../types'
import {
  EMPTY_ENGINE, findSounds, loadEngineBatch, recordReelWatch, withoutWatched, type EngineState,
} from '../services/useCases'

export { isOffline }

/* ---------- keys ---------- */

export const reelKeys = {
  all: ['reels'] as const,
  engine: () => ['reels', 'engine'] as const,
  following: () => ['reels', 'following'] as const,
  byAuthor: (authorId: string) => ['reels', 'by-author', authorId] as const,
  watched: (size: number) => ['reels', 'watched', size] as const,
}

export const soundKeys = {
  all: ['sounds'] as const,
  detail: (id: string) => ['sounds', 'detail', id] as const,
  usage: (id: string) => ['sounds', 'usage', id] as const,
  search: (q: string, category: string) => ['sounds', 'search', q, category] as const,
  posts: (id: string) => ['sounds', 'posts', id] as const,
}

/* ---------- reads ---------- */

/** The For-you engine, batch by batch. A refresh starts a new server session. */
export function useReelEngineFeed(batch = 10, enabled = true) {
  /* Only the session id is remembered; the cursor is the infinite query's own
     page param, so a refetch of page N replays the right cursor. */
  const sessionId = React.useRef<string | null>(null)
  return useApiInfinite<Reel>(
    reelKeys.engine(),
    async (cursor, signal) => {
      const state: EngineState = cursor ? { sessionId: sessionId.current, cursor } : EMPTY_ENGINE
      const res = await loadEngineBatch(api.reels, state, cursor ? 'more' : 'refresh', { batch, signal })
      sessionId.current = res.state.sessionId
      return { items: res.items, nextCursor: res.allCaughtUp ? null : res.state.cursor }
    },
    { enabled },
  )
}

export function useReelsByAuthor(authorId: string | null | undefined, pageSize = 20) {
  return useApiInfinite<Reel>(
    reelKeys.byAuthor(String(authorId)),
    async (cursor, signal) => {
      const items = await api.reels.byAuthor(String(authorId), { cursor, pageSize, signal })
      return { items, nextCursor: items.length >= pageSize ? items[items.length - 1]?.createdAt ?? null : null }
    },
    { enabled: !!authorId },
  )
}

export function useFollowingReels(pageSize = 20) {
  return useApiInfinite<Reel>(
    reelKeys.following(),
    async cursor => {
      const items = await api.reels.following({ cursor, pageSize })
      return { items, nextCursor: items.length >= pageSize ? items[items.length - 1]?.createdAt ?? null : null }
    },
  )
}

export function useWatchedReels(size = 20, enabled = true) {
  return useApiQuery<WatchedPage>(reelKeys.watched(size), () => api.reels.watched({ size }), { enabled })
}

export function useSound(id: string | null | undefined) {
  return useApiQuery<Sound | null>(soundKeys.detail(String(id)), () => api.sounds.get(String(id)), { enabled: !!id })
}

export function useSoundUsage(id: string | null | undefined) {
  return useApiQuery<SoundUsage>(soundKeys.usage(String(id)), () => api.sounds.usage(String(id)), { enabled: !!id })
}

/** Blank query browses `category`; anything else searches. */
export function useSoundPicker(query: string, category?: SoundCategory) {
  const q = query.trim()
  return useApiQuery<Sound[]>(soundKeys.search(q, category || ''), () => findSounds(api.sounds, q, { category }), { staleTime: 60_000 })
}

/* ---------- writes ---------- */

interface Restore { previous: [readonly unknown[], WatchedPage | undefined][] }

/** Delete one watched-history entry; it disappears from the cached pages immediately. */
export function useRemoveWatched() {
  const qc = useQueryClient()
  return useApiMutation<string, void>(
    id => api.reels.deleteWatched(id),
    {
      networkMode: 'offlineFirst',
      onMutate: async (id): Promise<Restore> => {
        await qc.cancelQueries({ queryKey: [...reelKeys.all, 'watched'] })
        const previous = qc.getQueriesData<WatchedPage>({ queryKey: [...reelKeys.all, 'watched'] })
        previous.forEach(([key, data]) => { if (data) qc.setQueryData(key, withoutWatched(data, id)) })
        return { previous }
      },
      onError: (_e, _id, ctx) => (ctx as Restore | undefined)?.previous.forEach(([key, data]) => qc.setQueryData(key, data)),
      onSettled: () => { void qc.invalidateQueries({ queryKey: [...reelKeys.all, 'watched'] }) },
    },
  )
}

/** Clear the whole watched history, optimistically. */
export function useClearWatched() {
  const qc = useQueryClient()
  return useApiMutation<void, void>(
    () => api.reels.clearWatched(),
    {
      networkMode: 'offlineFirst',
      onMutate: async (): Promise<Restore> => {
        await qc.cancelQueries({ queryKey: [...reelKeys.all, 'watched'] })
        const previous = qc.getQueriesData<WatchedPage>({ queryKey: [...reelKeys.all, 'watched'] })
        previous.forEach(([key, data]) => { if (data) qc.setQueryData(key, { ...data, items: [], hasMore: false }) })
        return { previous }
      },
      onError: (_e, _v, ctx) => (ctx as Restore | undefined)?.previous.forEach(([key, data]) => qc.setQueryData(key, data)),
      onSettled: () => { void qc.invalidateQueries({ queryKey: [...reelKeys.all, 'watched'] }) },
    },
  )
}

/** Write one watch-history row (guarded: once per view, ≥3s). Pass a long-lived `recorded` set. */
export function useRecordWatch(signedIn: boolean) {
  const recorded = React.useRef<Set<string>>(new Set())
  return useApiMutation<{ reelId: string; seconds: number }, boolean>(
    ({ reelId, seconds }) => recordReelWatch(api.reels, reelId, seconds, { signedIn, recorded: recorded.current }),
    { networkMode: 'offlineFirst', retry: false },
  )
}
