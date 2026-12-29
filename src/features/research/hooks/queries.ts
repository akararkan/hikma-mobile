/* =========================================================
   Research server-state hooks (TanStack Query via the app's
   thin wrappers). Reads go through the gateway registry
   (`api.research`), so they run unchanged against HTTP or the
   in-memory mock.

   Lists are offset-paged on the wire with no envelope; the
   adapter below turns a short page into "no next cursor", the
   same rule `usePaged` applies.

   Lifecycle writes (publish …) are deliberately NOT optimistic:
   a publish can be held for review and guessing would show a
   paper as live. Save and like ARE optimistic, with a snapshot,
   rollback and a reconcile. Mutations keep the default
   `networkMode: 'online'` — offline taps are held, then replay.
   ========================================================= */
import { useQueryClient } from '@tanstack/react-query'
import { adapters, api } from '@/shared/api'
import { useApiInfinite, useApiMutation, useApiQuery } from '@/shared/query/hooks'
import {
  commentOnResearch, runLifecycle, setResearchLiked, setResearchSaved,
  type LifecycleAction, type LifecycleResult, type SaveOutcome,
} from '../services/useCases'
import type { RawPage, ResearchCard, ResearchDetail } from '../types'

export const researchKeys = {
  all: ['research'] as const,
  lists: () => ['research', 'list'] as const,
  feed: () => ['research', 'list', 'feed'] as const,
  mine: (scope: 'drafts' | 'all') => ['research', 'list', 'mine', scope] as const,
  byTag: (tags: string) => ['research', 'list', 'tag', tags] as const,
  saved: (collection?: string) => ['research', 'list', 'saved', collection ?? '*'] as const,
  detail: (id: string) => ['research', 'detail', id] as const,
  comments: (id: string) => ['research', 'comments', id] as const,
  trendingTags: (limit: number) => ['research', 'trending-tags', limit] as const,
  collections: () => ['research', 'saved-collections'] as const,
}

const PAGE = 20

/** Offset pages -> cursor pages. A short page is the last page. */
function paged(load: (page: number, size: number) => Promise<ResearchCard[]>) {
  return async (cursor: string | null) => {
    const page = cursor ? Number(cursor) : 0
    const items = await load(page, PAGE)
    return { items, nextCursor: items.length < PAGE ? null : String(page + 1) }
  }
}

export function useResearchFeed() {
  return useApiInfinite<ResearchCard>(researchKeys.feed(), paged((page, size) => api.research.feed({ page, size })))
}

export function useMyResearch(scope: 'drafts' | 'all', enabled = true) {
  return useApiInfinite<ResearchCard>(
    researchKeys.mine(scope),
    paged((page, size) => (scope === 'drafts' ? api.research.myDrafts({ page, size }) : api.research.myAll({ page, size }))),
    { enabled },
  )
}

export function useResearchByTag(tag: string | undefined) {
  return useApiInfinite<ResearchCard>(
    researchKeys.byTag(tag ?? ''),
    paged((page, size) => api.research.byTags(tag as string, { page, size })),
    { enabled: !!tag },
  )
}

export function useSavedResearch(collection?: string) {
  return useApiInfinite<ResearchCard>(
    researchKeys.saved(collection),
    paged((page, size) => (collection
      ? api.research.mySavedCollection(collection, { page, size })
      : api.research.mySaved({ page, size }))),
  )
}

/** One paper, mapped to the detail view. */
export function useResearch(id: string | undefined) {
  return useApiQuery<ResearchDetail>(
    researchKeys.detail(id ?? ''),
    async () => adapters.researchDetailFrom(await api.research.get(id)) as ResearchDetail,
    { enabled: !!id },
  )
}

export function useResearchComments(id: string | undefined, page = 0) {
  return useApiQuery<RawPage>(
    [...researchKeys.comments(id ?? ''), page],
    () => api.research.comments(id as string, { page, size: PAGE }),
    { enabled: !!id },
  )
}

export function useTrendingResearchTags(limit = 20) {
  return useApiQuery<string[]>(researchKeys.trendingTags(limit), () => api.research.trendingTags(limit), { staleTime: 10 * 60_000 })
}

export function useResearchCollections() {
  return useApiQuery<string[]>(researchKeys.collections(), () => api.research.savedCollections())
}

/** publish / unpublish / archive / retract / unretract. Resolves with `held` for a moderation hold. */
export function useResearchLifecycle(id: string) {
  return useApiMutation<LifecycleAction, LifecycleResult>(
    action => runLifecycle(api.research, id, action),
    { invalidate: [researchKeys.detail(id), researchKeys.lists()] },
  )
}

export function useCommentOnResearch(id: string) {
  return useApiMutation<{ content: string; parentId?: string | null }, unknown>(
    ({ content, parentId }) => commentOnResearch(api.research, id, content, parentId ?? null),
    { invalidate: [researchKeys.comments(id), researchKeys.detail(id)] },
  )
}

/* ---------------------------------------------------------
   Optimistic save / like on the detail cache.
   --------------------------------------------------------- */

type DetailSnap = { prev?: ResearchDetail }

export function useToggleResearchSave(id: string) {
  const qc = useQueryClient()
  const key = researchKeys.detail(id)
  return useApiMutation<{ saved: boolean; collection?: string }, SaveOutcome>(
    ({ saved, collection }) => setResearchSaved(api.research, id, saved, collection),
    {
      onMutate: async ({ saved }): Promise<DetailSnap> => {
        await qc.cancelQueries({ queryKey: key })
        const prev = qc.getQueryData<ResearchDetail>(key)
        qc.setQueryData<ResearchDetail>(key, d => d && {
          ...d, saved,
          metrics: { ...d.metrics, saves: Math.max(0, d.metrics.saves + (saved === d.saved ? 0 : saved ? 1 : -1)) },
        })
        return { prev }
      },
      onError: (_e, _v, ctx) => {
        const prev = (ctx as DetailSnap | undefined)?.prev
        if (prev) qc.setQueryData(key, prev)
      },
      onSettled: () => {
        void qc.invalidateQueries({ queryKey: key })
        void qc.invalidateQueries({ queryKey: researchKeys.saved() })
        void qc.invalidateQueries({ queryKey: researchKeys.collections() })
      },
    },
  )
}

export function useToggleResearchLike(id: string) {
  const qc = useQueryClient()
  const key = researchKeys.detail(id)
  return useApiMutation<boolean, { liked: boolean; reactions: number }>(
    liked => setResearchLiked(api.research, id, liked),
    {
      onMutate: async (liked): Promise<DetailSnap> => {
        await qc.cancelQueries({ queryKey: key })
        const prev = qc.getQueryData<ResearchDetail>(key)
        qc.setQueryData<ResearchDetail>(key, d => d && {
          ...d, liked,
          metrics: { ...d.metrics, reactions: Math.max(0, d.metrics.reactions + (liked === d.liked ? 0 : liked ? 1 : -1)) },
        })
        return { prev }
      },
      onError: (_e, _v, ctx) => {
        const prev = (ctx as DetailSnap | undefined)?.prev
        if (prev) qc.setQueryData(key, prev)
      },
      onSettled: () => { void qc.invalidateQueries({ queryKey: key }) },
    },
  )
}
