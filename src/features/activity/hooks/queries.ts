/* =========================================================
   Activity server-state — TanStack Query keys + hooks over
   `api.activity`.

   History pages with the server's quirky paging: the cursor is the
   oldest row's `createdAt`, used as the INCLUSIVE `to` bound of the
   next request (the `page` param is ignored server-side), so the
   anchor row comes back every time and is de-duplicated here.

   Return shape = the app's useApiInfinite shape plus `offline`
   (true while the request is paused for lack of a connection).
   Deletes are OPTIMISTIC with snapshot rollback; a 404 on delete
   counts as success (the row was already gone).
   ========================================================= */
import { useQueryClient, type InfiniteData, type QueryClient, type QueryKey } from '@tanstack/react-query'
import { api } from '@/shared/api'
import { isNotFound } from '@/shared/api/errors.js'
import { useApiInfinite, useApiMutation, type Page } from '@/shared/query/hooks'
import { clearActivity, loadActivityPage, type ActivityFilters, type ClearResult } from '../services/useCases'
import type { ActivityItem, ActivityType } from '../types'

export const activityKeys = {
  all: ['activity'] as const,
  history: (filters: ActivityFilters = {}) => [...activityKeys.all, 'history', filters] as const,
  histories: () => [...activityKeys.all, 'history'] as const,
}

const PAGE_SIZE = 30

/** The history for one filter set (types / from / to), newest first. */
export function useActivityHistory(filters: ActivityFilters = {}, opts: { enabled?: boolean; pageSize?: number } = {}) {
  const size = opts.pageSize ?? PAGE_SIZE
  const r = useApiInfinite<ActivityItem>(
    activityKeys.history(filters),
    async (cursor, signal) => loadActivityPage(api.activity, filters, { cursor, size, signal }),
    { enabled: opts.enabled },
  )
  // The inclusive `to` anchor re-serves one row per page — keep the first copy.
  const seen = new Set<string>()
  const items = r.items.filter(i => (seen.has(i.id) ? false : (seen.add(i.id), true)))
  return { ...r, items, offline: r.query.fetchStatus === 'paused' }
}

type HistoryPages = InfiniteData<Page<ActivityItem>>
type Snapshot = [QueryKey, unknown][]
const snapshot = (qc: QueryClient): Snapshot => qc.getQueriesData({ queryKey: activityKeys.histories() }) as Snapshot
const restore = (qc: QueryClient, snap?: Snapshot) => { for (const [k, v] of snap ?? []) qc.setQueryData(k, v) }

function mapHistory(qc: QueryClient, fn: (items: ActivityItem[]) => ActivityItem[]): void {
  qc.setQueriesData<HistoryPages>({ queryKey: activityKeys.histories() }, old =>
    old && { ...old, pages: old.pages.map(p => ({ ...p, items: fn(p.items) })) })
}

/** Put a live (stream) row at the head of every cached history it belongs in. */
export function prependActivityInCache(qc: QueryClient, row: ActivityItem): void {
  qc.setQueriesData<HistoryPages>({ queryKey: activityKeys.histories() }, old => {
    if (!old?.pages.length || old.pages.some(p => p.items.some(i => i.id === row.id))) return old
    const [first, ...rest] = old.pages
    return { ...old, pages: [{ ...first, items: [row, ...first.items] }, ...rest] }
  })
}

/** Delete one entry. The row leaves every cached list at once; a failure other
 *  than 404 restores the snapshot and surfaces the error. */
export function useRemoveActivity() {
  const qc = useQueryClient()
  return useApiMutation<ActivityItem, unknown>(
    async row => {
      try { return await api.activity.remove(row.id) } catch (e) { if (isNotFound(e)) return; throw e }
    },
    {
      onMutate: async row => {
        await qc.cancelQueries({ queryKey: activityKeys.histories() })
        const snap = snapshot(qc)
        mapHistory(qc, items => items.filter(i => i.id !== row.id))
        return { snap }
      },
      onError: (_e, _row, ctx) => restore(qc, (ctx as { snap: Snapshot } | undefined)?.snap),
    },
  )
}

/** Clear one type (or all). Resolves `{ deleted, capReached }`; at the cap the
 *  list is refetched instead of emptied (call again to clear the rest). */
export function useClearActivity() {
  const qc = useQueryClient()
  return useApiMutation<ActivityType | null | undefined, ClearResult>(
    type => clearActivity(api.activity, type),
    {
      onMutate: async type => {
        await qc.cancelQueries({ queryKey: activityKeys.histories() })
        const snap = snapshot(qc)
        mapHistory(qc, items => (type ? items.filter(i => i.type !== type) : []))
        return { snap }
      },
      onError: (_e, _t, ctx) => restore(qc, (ctx as { snap: Snapshot } | undefined)?.snap),
      onSettled: () => { void qc.invalidateQueries({ queryKey: activityKeys.histories() }) },
    },
  )
}
