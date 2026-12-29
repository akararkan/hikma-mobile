/* =========================================================
   Search server-state — TanStack Query keys + hooks over
   `api.search`.

   Cursor paging only (see useCases): the first page enters cursor
   mode through the head sentinel, so `nextCursor` is real.

   Return shape = the app's useApiInfinite / useApiQuery shape plus
   `offline` (request paused for lack of a connection) and, for
   results, `degraded` (the index is down: show the banner, never an
   error toast). Search is read-only, so there is no mutation here —
   recents are device-local (see recordSearch).
   ========================================================= */
import { api } from '@/shared/api'
import { useApiInfinite, useApiQuery, type Page } from '@/shared/query/hooks'
import { hitKey, searchPreview, searchTyped, type SearchTab, type TypedPage } from '../services/useCases'
import type { SearchResult } from '../types'

export const searchKeys = {
  all: ['search'] as const,
  results: (q: string, tab: SearchTab = 'ALL') => [...searchKeys.all, 'results', tab, q.trim()] as const,
  preview: (q: string) => [...searchKeys.all, 'preview', q.trim()] as const,
}

const isOffline = (q: { fetchStatus: string }) => q.fetchStatus === 'paused'

/** Full results for a tab, cursor-paged. Idle while the query is blank. */
export function useSearchResults(q: string, opts: { tab?: SearchTab; size?: number; enabled?: boolean } = {}) {
  const tab = opts.tab ?? 'ALL'
  const term = q.trim()
  const r = useApiInfinite<SearchResult>(
    searchKeys.results(term, tab),
    async (cursor, signal) => {
      const page = await searchTyped(api.search, term, { tab, cursor, size: opts.size, signal })
      /* `degraded` rides along on the page so the hook can report it. */
      return { items: page.items, nextCursor: page.nextCursor, degraded: page.degraded } as Page<SearchResult> & { degraded: boolean }
    },
    { enabled: !!term && opts.enabled !== false, staleTime: 60_000 },
  )
  // A ranked merge can re-emit a row across pages — keep the first copy.
  const seen = new Set<string>()
  const items = r.items.filter(h => { const k = hitKey(h); if (seen.has(k)) return false; seen.add(k); return true })
  const pages = r.query.data?.pages as (Page<SearchResult> & { degraded?: boolean })[] | undefined
  const degraded = !!pages?.[0]?.degraded && !items.length
  return { ...r, items, degraded, offline: isOffline(r.query) }
}

/** The typeahead window: a few rows across all types. */
export function useSearchPreview(q: string, opts: { enabled?: boolean } = {}) {
  const term = q.trim()
  const r = useApiQuery<TypedPage>(
    searchKeys.preview(term),
    signal => searchPreview(api.search, term, signal),
    { enabled: !!term && opts.enabled !== false, staleTime: 30_000 },
  )
  return { ...r, items: r.data?.items ?? [], degraded: !!r.data?.degraded, offline: isOffline(r.query) }
}
