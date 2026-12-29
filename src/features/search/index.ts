/* =========================================================
   Search — public API: contract types, DI use cases, query keys
   and hooks. The component barrel (components/index.ts) stays
   separate: screens and composers import UI from there.
   ========================================================= */
export * from './types'

export {
  tabToTypes, searchTyped, searchPreview, hitKey, mergeResults,
  recordSearch, forgetSearch, loadRemoteHistory, RECENTS_CAP, SEARCH_TRAIL_TYPES,
  type SearchTab, type TypedPage, type RecentKind, type RecentSearch, type RecentSearchStore, type SearchTrailSource,
} from './services/useCases'

export { searchKeys, useSearchResults, useSearchPreview } from './hooks/queries'

/* Pure helpers and constants that other features consume (re-exported so they
   never import this feature's HTTP driver directly). */
export { hitHref } from './services/search.js'

/* The tag page entry (v2 with a legacy fallback). The topics feature's tag route renders it. */
export { default as TagPageEntry } from './screens/TagPageEntry'
