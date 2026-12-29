/* Public API of the tags feature (hashtags). Types, use cases, query keys and hooks only — screens are reached
   through the router, never imported from here (keeps the dependency graph acyclic).
   The knowledge taxonomy (topics, madhhabs, specializations) was removed on 2026-12-26 (owner: "the topic we
   dont need it"); the folder keeps its old name so the tag routes do not move. */
export type * from './types'
export { normalizeTagList, suggestTags } from './services/useCases'
export {
  topicsKeys, useTrendingTags, useTagContent, useTagUsage, useTagSuggestions,
} from './hooks/queries'

/* Pure helpers that other features consume (re-exported so they never import this feature's HTTP driver directly). */
export { normalizeTag, normalizeTags } from './services/tags.js'
