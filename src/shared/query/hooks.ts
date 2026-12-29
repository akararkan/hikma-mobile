/* =========================================================
   Thin hooks over TanStack Query that speak the app's
   existing contracts, so a screen moves off `useAsync` with a
   mechanical change:

     useAsync(fn, {deps})   →  useApiQuery(key, fn)
        .data / .loading / .refreshing / .error / .reload / .refresh
        — the SAME field names, so JSX does not change.

   `signal` is forwarded to the api layer so unmounts and key
   changes abort in flight, exactly as useAsync did.

   Keys are tuples starting with a domain string
   (['settings','appearance'], ['feed', cursor]); invalidate by
   prefix: queryClient.invalidateQueries({ queryKey: ['feed'] }).
   ========================================================= */
import {
  useInfiniteQuery, useMutation, useQuery, useQueryClient,
  type QueryKey, type UseMutationOptions, type UseQueryOptions,
} from '@tanstack/react-query'
import { errorText } from '@/shared/api/errors.js'

type Fetcher<T> = (signal: AbortSignal) => Promise<T>

export function useApiQuery<T>(
  key: QueryKey,
  fn: Fetcher<T>,
  options: Omit<UseQueryOptions<T, any, T, QueryKey>, 'queryKey' | 'queryFn'> = {},
) {
  const q = useQuery<T, any, T, QueryKey>({
    queryKey: key,
    queryFn: ({ signal }) => fn(signal),
    ...options,
  })
  return {
    data: q.data ?? null,
    error: q.error,
    /** First load only — render a skeleton. */
    loading: q.isPending && q.fetchStatus !== 'idle',
    /** A refetch over existing data — drives the RefreshControl. */
    refreshing: q.isRefetching,
    reload: async () => { await q.refetch() },
    refresh: async () => { await q.refetch() },
    query: q,
  }
}

export interface Page<I> { items: I[]; nextCursor?: string | null }

/** Cursor pagination. `fn(cursor, signal)` returns `{ items, nextCursor }`. */
export function useApiInfinite<I>(
  key: QueryKey,
  fn: (cursor: string | null, signal: AbortSignal) => Promise<Page<I>>,
  options: { enabled?: boolean; staleTime?: number } = {},
) {
  const q = useInfiniteQuery<Page<I>, any, { pages: Page<I>[] }, QueryKey, string | null>({
    queryKey: key,
    initialPageParam: null,
    queryFn: ({ pageParam, signal }) => fn(pageParam, signal),
    getNextPageParam: last => last.nextCursor ?? undefined,
    ...options,
  })
  const items = q.data?.pages.flatMap(p => p.items) ?? []
  return {
    items,
    error: q.error,
    loading: q.isPending && q.fetchStatus !== 'idle',
    refreshing: q.isRefetching && !q.isFetchingNextPage,
    loadingMore: q.isFetchingNextPage,
    hasMore: !!q.hasNextPage,
    loadMore: () => { if (q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage() },
    refresh: async () => { await q.refetch() },
    query: q,
  }
}

/** Writes. Surfaces the server's own message via `errorText` and optionally
 *  invalidates query-key prefixes on success. */
export function useApiMutation<V, R = unknown>(
  fn: (vars: V) => Promise<R>,
  options: Omit<UseMutationOptions<R, any, V>, 'mutationFn'> & { invalidate?: QueryKey[] } = {},
) {
  const qc = useQueryClient()
  const { invalidate, onSuccess, ...rest } = options
  const m = useMutation<R, any, V>({
    mutationFn: fn,
    ...rest,
    onSuccess: async (data, vars, ctx, meta) => {
      if (invalidate) await Promise.all(invalidate.map(queryKey => qc.invalidateQueries({ queryKey })))
      return (onSuccess as any)?.(data, vars, ctx, meta)
    },
  })
  return {
    run: m.mutateAsync,
    pending: m.isPending,
    error: m.error,
    errorMessage: m.error ? errorText(m.error) : null,
    reset: m.reset,
  }
}
