/* =========================================================
   useSortFilter — the ONE hook for sorted, filtered lists
   (docs/fixes/BRIEF.md §5.1). Comments and Activity use it;
   the rules live in sortFilter.ts (Appendix C).

   · State is always valid (normalize).
   · Web: the state lives in the query string (?sort=oldest&…);
     a shared link opens the same view and wins over a saved
     choice. Bad values fall back to defaults.
   · `persistKey`: remember the choice on this device (Activity
     yes, Comments no — decision 3).
   · `gate`: every change makes answers in flight stale, so a
     late answer for an old sort never lands (RequestGate).
   ========================================================= */
import React from 'react'
import { Platform } from 'react-native'
import { storage } from '@/shared/storage/storage'
import {
  RequestGate, activeCount, filterHash, fromQuery, isDefault, normalize, toQuery,
  type SortMode, type State, type SurfaceName,
} from '@/shared/lib/sortFilter'

export interface UseSortFilterOptions {
  /** The sorts this screen supports right now (e.g. an Activity tab with no relevance score). */
  allowed?: readonly SortMode[]
  /** Remember the choice on this device under this key (per user is the caller's job: include the user id). */
  persistKey?: string
  /** Read and write the web query string (default true on web). */
  url?: boolean
}

const onWeb = () => Platform.OS === 'web' && typeof window !== 'undefined' && !!window.location

function readInitial(surface: SurfaceName, o: UseSortFilterOptions): State {
  if (o.url !== false && onWeb() && window.location.search.length > 1) {
    return fromQuery(surface, window.location.search, o.allowed)
  }
  if (o.persistKey) {
    try {
      const saved = storage.getItem(o.persistKey)
      if (saved) return fromQuery(surface, saved, o.allowed)
    } catch { /* a bad saved value is the same as none */ }
  }
  return normalize(surface, {}, o.allowed)
}

export function useSortFilter(surface: SurfaceName, options: UseSortFilterOptions = {}) {
  const { allowed, persistKey, url } = options
  const [chosen, setState] = React.useState<State>(() => readInitial(surface, options))
  const [gate] = React.useState(() => new RequestGate())

  /* What the screen shows: the user's choice, re-validated against the sorts this tab allows NOW. A tab without
     "Most engaged" falls back to its default; going back to a tab that has it brings the choice back. */
  const allowedKey = allowed ? allowed.join(',') : ''
  const state = React.useMemo(
    () => normalize(surface, { sort: chosen.sort, ...chosen.filters, from: chosen.from, to: chosen.to }, allowed),
    [surface, chosen, allowedKey],   // eslint-disable-line react-hooks/exhaustive-deps -- `allowed` is compared by value through allowedKey
  )

  /* Write-through: the URL (web) and the saved choice follow the state; every change makes old answers stale. */
  const query = toQuery(surface, state)
  React.useEffect(() => {
    gate.invalidate()
    if (url !== false && onWeb()) {
      const next = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
      if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
        window.history.replaceState(window.history.state, '', next)
      }
    }
    if (persistKey) { try { storage.setItem(persistKey, query) } catch { /* the view still works unsaved */ } }
  }, [query, url, persistKey, gate])

  const apply = React.useCallback((patch: Record<string, unknown>) => {
    setState(s => normalize(surface, { sort: s.sort, ...s.filters, from: s.from, to: s.to, ...patch }, allowed))
  }, [surface, allowedKey])   // eslint-disable-line react-hooks/exhaustive-deps -- see above

  return {
    state,
    query,
    /** Binds a server cursor to this sort and these filters. */
    hash: filterHash(surface, state),
    active: activeCount(surface, state),
    isDefault: isDefault(surface, state),
    gate,
    /** Ignores a second tap on the option already chosen. */
    setSort: (sort: SortMode) => { if (sort !== state.sort) apply({ sort }) },
    setFilter: (name: string, value: string) => { if (state.filters[name] !== value) apply({ [name]: value }) },
    /** Both or neither; from after to is ignored (normalize). */
    setDates: (from: string | null, to: string | null) => apply({ from, to }),
    /** Resets filters and dates, keeps the sort. */
    clear: () => setState(s => ({ ...normalize(surface, { sort: s.sort }, allowed) })),
  }
}

export type SortFilterApi = ReturnType<typeof useSortFilter>
