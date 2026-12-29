/* =========================================================
   AsyncBoundary — the one place a screen's data states are
   decided: loading → error → offline → empty → content.

   Feature state hooks (`useApiQuery`, `useApiInfinite`) already
   return `{ data | items, loading, refreshing, error, reload }`;
   hand those fields in and this renders the right design-system
   state, so no screen re-invents (or forgets) one.

   Precedence worth knowing:
     · Last-known data always wins over an error or offline flag
       — a cached list that failed to refresh is still the best
       thing to show. Staleness is signalled by the global
       OfflineBanner, not by blanking the screen.
     · Offline with NOTHING to show gets the calm offline state
       (not the danger-toned error) and a retry that works the
       moment connectivity returns.
   ========================================================= */
import React from 'react'
import { useOnline } from '@/shared/hooks/useOnline'
import { isNetworkError } from '@/shared/api/errors.js'
import { EmptyState, ErrorState, SkeletonList, type EmptyStateProps } from '@/shared/ui/State'

export interface AsyncBoundaryProps {
  loading: boolean
  error?: unknown
  /** True when there is something to render (data present / items.length > 0). */
  hasData: boolean
  /** Whether a successful load legitimately produced nothing. Defaults to !hasData. */
  empty?: boolean
  onRetry?: () => void
  /** What to show on first load. Defaults to a skeleton list. */
  skeleton?: React.ReactNode
  emptyState?: EmptyStateProps
  children: React.ReactNode
}

export function AsyncBoundary({
  loading, error, hasData, empty, onRetry, skeleton, emptyState, children,
}: AsyncBoundaryProps) {
  const online = useOnline()

  if (hasData) return <>{children}</>
  if (loading) return <>{skeleton ?? <SkeletonList count={5} />}</>
  if (error) {
    return <ErrorState error={!online && !isNetworkError(error) ? { status: undefined, message: '' } : error} onRetry={onRetry} />
  }
  if (!online) return <ErrorState error={{ status: undefined, message: '' }} onRetry={onRetry} />
  if (empty ?? true) return <EmptyState title={emptyState?.title ?? 'Nothing here yet'} {...emptyState} />
  return <>{children}</>
}
