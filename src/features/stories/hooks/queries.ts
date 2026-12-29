/* =========================================================
   Stories — query keys and TanStack Query hooks.

   Reads keep the `data / loading / refreshing / error / reload`
   shape; `isOffline(result)` flags a fetch parked for a connection.
   A story with no poll is a documented, expected 404 — `useStoryPoll`
   turns it into `data: null` rather than an error state.

   Optimistic writes (snapshot in `onMutate`, rollback in `onError`,
   invalidate in `onSettled`):
     · `useCastVote`          — the poll tally moves between sides at
       once and is replaced by the server's pair;
     · `useRemoveStory`       — the frame leaves the author's cached
       stack immediately;
     · `useSetCloseFriend`    — the close-circle list gains / loses the
       person in place;
     · `useReorderHighlights` — the new order is drawn first.
   All are 'offlineFirst': an offline tap fails fast and rolls back
   instead of lingering as a paused mutation. `useRecordStoryView` is
   fire-and-forget and never retried.
   ========================================================= */
import React from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api } from '@/shared/api'
import { isNotFound } from '@/shared/api/errors.js'
import { useApiMutation, useApiQuery } from '@/shared/query/hooks'
import { isOffline } from '@/features/posts/hooks/queries'
import type {
  CloseCircleRow, HighlightEntry, HighlightStoryEntry, MyPollVote, PollChoice, PollTally, StoryEntry, StoryPollEntity,
  StoryViewerRow,
} from '../types'
import { castVote, setCloseFriend, viewStory, withVote, type PollView } from '../services/useCases'

export { isOffline }

/* ---------- keys ---------- */

export const storyKeys = {
  all: ['stories'] as const,
  byAuthor: (authorId: string) => ['stories', 'by-author', authorId] as const,
  viewers: (storyId: string) => ['stories', 'viewers', storyId] as const,
  poll: (storyId: string) => ['stories', 'poll', storyId] as const,
  pollView: (pollId: string) => ['stories', 'poll-view', pollId] as const,
  pollResults: (pollId: string) => ['stories', 'poll-results', pollId] as const,
  highlights: (authorId: string) => ['stories', 'highlights', authorId] as const,
  highlightStories: (highlightId: string) => ['stories', 'highlight-stories', highlightId] as const,
  closeCircle: () => ['stories', 'close-circle'] as const,
}

/* ---------- reads ---------- */

export function useStoriesByAuthor(authorId: string | null | undefined) {
  return useApiQuery<StoryEntry[]>(storyKeys.byAuthor(String(authorId)), () => api.stories.byAuthor(authorId), {
    enabled: !!authorId, staleTime: 30_000,
  })
}

/** Author-only viewer log. */
export function useStoryViewers(storyId: string | null | undefined, enabled = true, pageSize = 50) {
  return useApiQuery<StoryViewerRow[]>(storyKeys.viewers(String(storyId)), () => api.stories.viewers(String(storyId), pageSize), {
    enabled: !!storyId && enabled,
  })
}

/** `data: null` for a story without a poll (the expected 404). */
export function useStoryPoll(storyId: string | null | undefined) {
  return useApiQuery<StoryPollEntity | null>(
    storyKeys.poll(String(storyId)),
    async () => {
      try { return await api.stories.getPoll(String(storyId)) } catch (e) {
        if (isNotFound(e)) return null
        throw e
      }
    },
    { enabled: !!storyId, retry: false },
  )
}

export function useMyPollVote(pollId: string | null | undefined, enabled = true) {
  return useApiQuery<MyPollVote>(storyKeys.pollView(String(pollId)), () => api.stories.myVote(String(pollId)), { enabled: !!pollId && enabled })
}

export function usePollResults(pollId: string | null | undefined) {
  return useApiQuery<PollTally>(storyKeys.pollResults(String(pollId)), () => api.stories.results(String(pollId)), { enabled: !!pollId })
}

export function useHighlights(authorId: string | null | undefined) {
  return useApiQuery<HighlightEntry[]>(storyKeys.highlights(String(authorId)), () => api.highlights.byAuthor(authorId), { enabled: !!authorId })
}

export function useHighlightStories(highlightId: string | null | undefined) {
  return useApiQuery<HighlightStoryEntry[]>(storyKeys.highlightStories(String(highlightId)), () => api.highlights.stories(String(highlightId)), {
    enabled: !!highlightId,
  })
}

export function useCloseCircle() {
  return useApiQuery<CloseCircleRow[]>(storyKeys.closeCircle(), () => api.closeCircle.list())
}

/* ---------- writes ---------- */

/** Fire-and-forget view log: once per frame, never your own, never retried. */
export function useRecordStoryView(viewerId: string | null | undefined) {
  const recorded = React.useRef<Set<string>>(new Set())
  return useApiMutation<Pick<StoryEntry, 'storyId' | 'authorId'>, boolean>(
    story => viewStory(api.stories, story, { viewerId, recorded: recorded.current }),
    { networkMode: 'offlineFirst', retry: false },
  )
}

interface VoteContext { previous: PollView }

/** The viewer's side and the live tally of one poll, in ONE cache entry so the
 *  vote buttons, the bar and the insights screen all agree. Seeded from
 *  `myVote` + `results`; `useCastVote` edits it optimistically. */
export const pollLocalKey = (pollId: string) => ['stories', 'poll-local', pollId] as const

export function usePollView(pollId: string | null | undefined, { signedIn = true }: { signedIn?: boolean } = {}) {
  return useApiQuery<PollView>(
    pollLocalKey(String(pollId)),
    async () => {
      const [mine, res] = await Promise.all([
        signedIn ? api.stories.myVote(String(pollId)).catch(() => null) : Promise.resolve(null),
        api.stories.results(String(pollId)),
      ])
      const choice = mine?.choice === 'A' || mine?.choice === 'B' ? mine.choice : null
      return { myChoice: choice, tally: { voteA: Number(res?.voteA) || 0, voteB: Number(res?.voteB) || 0 } }
    },
    { enabled: !!pollId },
  )
}

/** Vote or switch sides (optimistic on `pollLocalKey`; rolled back on failure). */
export function useCastVote(pollId: string) {
  const qc = useQueryClient()
  return useApiMutation<{ choice: PollChoice; view: PollView }, PollView>(
    async ({ choice, view }) => (await castVote(api.stories, pollId, view, choice)).settled,
    {
      networkMode: 'offlineFirst',
      onMutate: async ({ choice, view }): Promise<VoteContext> => {
        await qc.cancelQueries({ queryKey: pollLocalKey(pollId) })
        qc.setQueryData(pollLocalKey(pollId), withVote(view, choice))
        return { previous: view }
      },
      onError: (_e, _v, ctx) => { if (ctx) qc.setQueryData(pollLocalKey(pollId), (ctx as VoteContext).previous) },
      onSuccess: settled => { qc.setQueryData(pollLocalKey(pollId), settled) },
      onSettled: () => { void qc.invalidateQueries({ queryKey: storyKeys.pollResults(pollId) }) },
    },
  )
}

function snapshotAndSet<T>(qc: QueryClient, key: readonly unknown[], fn: (data: T) => T): () => void {
  const previous = qc.getQueryData<T>(key)
  if (previous !== undefined) qc.setQueryData(key, fn(previous))
  return () => { if (previous !== undefined) qc.setQueryData(key, previous) }
}

/** Delete a story; it leaves the author's cached stack immediately. */
export function useRemoveStory(authorId: string) {
  const qc = useQueryClient()
  return useApiMutation<string, void>(
    id => api.stories.remove(id),
    {
      networkMode: 'offlineFirst',
      onMutate: async (id) => {
        await qc.cancelQueries({ queryKey: storyKeys.byAuthor(authorId) })
        return { rollback: snapshotAndSet<StoryEntry[]>(qc, storyKeys.byAuthor(authorId), rows => rows.filter(s => s.storyId !== id)) }
      },
      onError: (_e, _id, ctx) => (ctx as { rollback: () => void } | undefined)?.rollback(),
      onSettled: () => { void qc.invalidateQueries({ queryKey: storyKeys.byAuthor(authorId) }) },
    },
  )
}

/** Add / remove someone from the close circle; the list updates in place. */
export function useSetCloseFriend(ownerId: string) {
  const qc = useQueryClient()
  return useApiMutation<{ friendId: string; member: boolean }, boolean>(
    ({ friendId, member }) => setCloseFriend(api.closeCircle, friendId, member),
    {
      networkMode: 'offlineFirst',
      onMutate: async ({ friendId, member }) => {
        await qc.cancelQueries({ queryKey: storyKeys.closeCircle() })
        return {
          rollback: snapshotAndSet<CloseCircleRow[]>(qc, storyKeys.closeCircle(), rows => member
            ? (rows.some(r => r.friendId === friendId) ? rows : [...rows, { ownerId, friendId, addedAt: new Date().toISOString() }])
            : rows.filter(r => r.friendId !== friendId)),
        }
      },
      onError: (_e, _v, ctx) => (ctx as { rollback: () => void } | undefined)?.rollback(),
      onSettled: () => { void qc.invalidateQueries({ queryKey: storyKeys.closeCircle() }) },
    },
  )
}

/** Reorder the viewer's highlights; the new order is drawn first. */
export function useReorderHighlights(ownerId: string) {
  const qc = useQueryClient()
  return useApiMutation<string[], HighlightEntry[]>(
    order => api.highlights.reorder(order),
    {
      networkMode: 'offlineFirst',
      onMutate: async (order) => {
        await qc.cancelQueries({ queryKey: storyKeys.highlights(ownerId) })
        return {
          rollback: snapshotAndSet<HighlightEntry[]>(qc, storyKeys.highlights(ownerId), rows => {
            const ranked = order.map(id => rows.find(h => h.highlightId === id)).filter((h): h is HighlightEntry => !!h)
            return [...ranked, ...rows.filter(h => !ranked.includes(h))].map((h, i) => ({ ...h, displayOrder: i }))
          }),
        }
      },
      onError: (_e, _v, ctx) => (ctx as { rollback: () => void } | undefined)?.rollback(),
      onSuccess: rows => { qc.setQueryData(storyKeys.highlights(ownerId), rows) },
    },
  )
}
