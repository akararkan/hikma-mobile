/* Public API of the research feature. Types, use cases, query keys and hooks only —
   screens and components are reached through the router, never imported from here
   (keeps the dependency graph acyclic). */
export type * from './types'
export {
  runLifecycle, publishResearch, publishBlockers, setResearchSaved, setResearchLiked, commentOnResearch,
  type LifecycleAction, type LifecycleResult, type SaveOutcome, type ReactOutcome,
} from './services/useCases'
export {
  researchKeys, useResearchFeed, useMyResearch, useResearchByTag, useSavedResearch, useResearch,
  useResearchComments, useTrendingResearchTags, useResearchCollections, useResearchLifecycle,
  useCommentOnResearch, useToggleResearchSave, useToggleResearchLike,
} from './hooks/queries'
