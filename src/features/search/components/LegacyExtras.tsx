/* =========================================================
   LegacyExtras — the "also in Q&A, research and sounds" block
   under the engine's Top results.

   The v2 engine answers posts, reels, people and tags. Questions,
   research and sounds are still searched by the legacy Elasticsearch
   endpoint, so the Top tab appends a small slice of them instead of
   silently dropping those types. Best-effort: a failure or an empty
   answer renders nothing (the engine's results are the page).
   ========================================================= */
import React from 'react'
import { View } from 'react-native'
import { api } from '@/shared/api'
import { useApiQuery } from '@/shared/query/hooks'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Divider, Text } from '@/shared/ui'
import { SearchResultRow } from '@/features/search/components/SearchResultRow'
import { LEGACY_EXTRA_TYPES } from '../lib/tabs'
import { useSearchText } from '../hooks/useSearchText'
import type { SearchResult } from '../types'

export function LegacyExtras({ query, onHit }: { query: string; onHit: (hit: any) => void }) {
  const t = useTheme()
  const { s } = useSearchText()
  const term = query.trim()
  const r = useApiQuery<SearchResult[]>(
    ['search', 'legacy-extras', term],
    async signal => (await api.search.stream(term, { types: [...LEGACY_EXTRA_TYPES], size: 5, signal })).results,
    { enabled: !!term, staleTime: 60_000, retry: false },
  )
  const rows = r.data ?? []
  if (!rows.length) return null
  return (
    <View style={{ paddingTop: space.lg }}>
      <Divider />
      <Text variant="headline" style={{ paddingHorizontal: t.layout.screenPadding, paddingTop: space.lg, paddingBottom: space.sm }}>
        {s('search.more_elsewhere')}
      </Text>
      {rows.map(hit => (
        <SearchResultRow key={`${hit.contentType}:${hit.contentId}`} hit={hit as any} showType onPress={() => onHit(hit)} />
      ))}
    </View>
  )
}
