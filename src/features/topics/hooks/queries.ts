/* =========================================================
   Tag server-state hooks. Tag reads (trending, content, usage,
   autocomplete) are ordinary short-lived queries. There are no
   writes in this feature, so nothing here is optimistic.
   ========================================================= */
import { api } from '@/shared/api'
import { useApiInfinite, useApiQuery } from '@/shared/query/hooks'
import type { TagContentRow, TagScope, TagSuggestion, TagUsage, TrendingTag } from '../types'
import { suggestTags } from '../services/useCases'

export const topicsKeys = {
  all: ['topics'] as const,
  trending: (scope: string, limit: number) => ['topics', 'tags', 'trending', scope, limit] as const,
  tagContent: (tag: string) => ['topics', 'tags', 'content', tag] as const,
  tagUsage: (tag: string, scope: string) => ['topics', 'tags', 'usage', tag, scope] as const,
  tagSearch: (prefix: string, scope: string) => ['topics', 'tags', 'search', prefix, scope] as const,
}

export function useTrendingTags(scope: TagScope | string = 'ALL', limit = 20) {
  return useApiQuery<TrendingTag[]>(topicsKeys.trending(scope, limit), () => api.tags.trending({ scope, limit }), { staleTime: 5 * 60_000 })
}

/** Newest-first content for one tag (posts, reels, questions, research). */
export function useTagContent(tag: string | undefined) {
  return useApiInfinite<TagContentRow>(
    topicsKeys.tagContent(tag ?? ''),
    async cursor => {
      const res = await api.tags.content(tag as string, { cursor })
      return { items: res.items, nextCursor: res.nextCursor || null }
    },
    { enabled: !!tag },
  )
}

export function useTagUsage(tag: string | undefined, scope: TagScope | '*' | string = 'ALL') {
  return useApiQuery<TagUsage>(topicsKeys.tagUsage(tag ?? '', scope), () => api.tags.usage(tag as string, { scope }), { enabled: !!tag })
}

/** Chip-input autocomplete. Disabled for a blank prefix. */
export function useTagSuggestions(prefix: string, chosen: readonly string[] = [], scope: TagScope | string = 'ALL') {
  const p = prefix.trim()
  return useApiQuery<TagSuggestion[]>(
    topicsKeys.tagSearch(p, scope),
    () => suggestTags(api.tags, p, chosen, scope),
    { enabled: !!p, staleTime: 60_000 },
  )
}
