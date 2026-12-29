/* =========================================================
   The search/discovery domain's public surface.

   Composers reach for MentionAutocomplete and TagChipInput;
   Explore, the tag pages and the people picker share the rest.
   ========================================================= */
export {
  TYPE_ICON, TYPE_LABEL, TAB_LABEL, typeSkin, contentHref, formatDuration,
  searchTags, searchStream, tagContent, listActivity, streamActivity, searchUsers,
  resolveEmail, looksLikeEmail,
  type SearchType, type TabKey, type TagScope, type SearchHit, type SearchEnvelope,
  type TrendingTag, type TagSuggestion, type TagContentItem, type TagContentPage,
  type Sound, type PeopleRow, type ActivityRow,
} from '@/features/search/components/searchTypes'

export { usePushHit, canOpen, href, type PushHitOptions } from '@/features/search/components/pushHit'
export { emitPick, onPick, usePickResult, PICKER_EVENT } from '@/features/search/components/pickerBus'
export { recentSearches, type Recent, type RecentKind } from '@/features/search/components/recentSearches'
export { useTransientRetry } from '@/features/search/components/useTransientRetry'
export { useDebouncedQuery, type DebouncedQuery, type DebouncedQueryOptions } from '@/features/search/components/useDebouncedQuery'

export { SearchResultRow, SearchResultSkeletonList, type SearchResultRowProps } from '@/features/search/components/SearchResultRow'
export { SearchTypeTabs, SEARCH_TABS, ENGINE_ONLY_TABS, type SearchTypeTabsProps } from '@/features/search/components/SearchTypeTabs'
export { SearchDegradedBanner } from '@/features/search/components/SearchDegradedBanner'
export { TrendingTagRail, TRENDING_STALE_MS } from '@/features/search/components/TrendingTagRail'
export { ScopeTagRail, type ScopeTagRailProps } from '@/features/search/components/ScopeTagRail'
export { TagContentRow } from '@/features/search/components/TagContentRow'
export { FollowButton, type FollowButtonProps } from '@/features/search/components/FollowButton'
export { SoundSheet } from '@/features/search/components/SoundSheet'
export { TagChipInput, type TagChipInputProps } from '@/features/search/components/TagChipInput'
export {
  MentionAutocomplete, useMentionSuggest, detectMention, FOLLOWERS_SENTINEL_ID,
  type MentionUser, type MentionAutocompleteProps, type Selection,
} from '@/features/search/components/MentionAutocomplete'
export {
  MentionHighlightedText, type ParsedTokens, type ParsedToken,
} from '@/features/search/components/MentionHighlightedText'

/* v2 tag & search engine (backend docs/search/TAG_SEARCH.md): composer help and suggestions. */
export { TagAssistBar } from '@/features/search/components/TagAssistBar'
export { suggestTags, type TagSuggestionRow } from '@/features/search/hooks/tagSuggest'
export { EngineTrending } from '@/features/search/components/EngineTrending'
