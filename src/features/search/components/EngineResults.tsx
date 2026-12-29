/* =========================================================
   EngineResults — one Explore tab's results from the v2 engine.

   States, in the order a user can hit them:
     skeleton        first load
     rate-limited    429 → a calm line, not an error screen
     failed closed   meta.degradedStages has `visibility-gate`: the
                     server emptied the page ON PURPOSE (it could not
                     verify what you may see). Never an "empty" state,
                     because "nothing found" would be a lie.
     error           anything else → retry
     empty           zero results → related tags/searches, never a
                     dead end (spec §6)
     results         rows, "Showing results for…" when the server
                     corrected the spelling, related chips at the end

   Feedback (impressions / clicks) is queued, batched and
   best-effort — see useSearchFeedback. Impressions fire only for
   rows that stayed ≥ 50% visible for 600 ms.
   ========================================================= */
import React from 'react'
import { Keyboard, RefreshControl, StyleSheet, View, type ViewToken } from 'react-native'
import { FlashList } from '@shopify/flash-list'
import { isRateLimited } from '@/shared/api'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Callout, Divider, EmptyState, ErrorState, ListFooter, Text, Touchable } from '@/shared/ui'
import { SearchResultSkeletonList } from '@/features/search/components/SearchResultRow'
import {
  EngineContentRow, EnginePersonRow, EngineTagCard, EngineTagRow, RelatedChips, SupportCard,
} from '@/features/search/components/EngineRows'
import { useEngineResults, type EngineRow } from '../hooks/engine'
import { useSearchFeedback } from '../hooks/useSearchFeedback'
import { useSearchText } from '../hooks/useSearchText'
import { isolate } from '../lib/highlight'
import type { EngineFilters, ExploreTab } from '../lib/tabs'
import type { EngineContentItem, EnginePerson } from '../types/engine'

export interface EngineResultsProps {
  query: string
  tab: ExploreTab
  filters: EngineFilters
  bottomPad: number
  onOpen: (item: EngineContentItem) => void
  onTag: (key: string) => void
  onPerson: (person: EnginePerson) => void
  onSearch: (q: string) => void
  onJumpTab: (tab: ExploreTab) => void
  /** Rendered under the last row — the legacy "also in Q&A / research / sounds" block on the Top tab. */
  footerExtra?: React.ReactNode
  /** Header above the filter-independent banners (the filter bar lives in the screen, not here). */
  listHeader?: React.ReactNode
}

const keyOf = (r: EngineRow) => r.key
const kindOf = (r: EngineRow) => r.kind
const Sep = () => <Divider inset={16} />
const VIEWABILITY = { itemVisiblePercentThreshold: 50, minimumViewTime: 600 }

export function EngineResults({
  query, tab, filters, bottomPad, onOpen, onTag, onPerson, onSearch, onJumpTab, footerExtra, listHeader,
}: EngineResultsProps) {
  const t = useTheme()
  const { s } = useSearchText()
  const r = useEngineResults(query, tab, filters)
  const fb = useSearchFeedback(r.meta?.queryId)

  const open = React.useCallback((item: EngineContentItem, position: number) => {
    fb.click(item, position)
    onOpen(item)
  }, [fb, onOpen])

  const renderItem = React.useCallback(({ item }: { item: EngineRow }) => {
    switch (item.kind) {
      case 'tagcard': return <EngineTagCard tag={item.tag} onOpen={onTag} />
      case 'content': return <EngineContentRow item={item.item} position={item.position} onOpen={open} onTag={onTag} />
      case 'person': return <EnginePersonRow person={item.person} onOpen={onPerson} />
      case 'tag': return <EngineTagRow tag={item.tag} onOpen={onTag} />
    }
  }, [open, onTag, onPerson])

  /* Stable callback (FlashList, like FlatList, must not see it change) that
     reads the latest feedback handle from a ref kept current by an effect. */
  const fbRef = React.useRef(fb)
  React.useEffect(() => { fbRef.current = fb }, [fb])
  const onViewable = React.useCallback(({ viewableItems }: { viewableItems: ViewToken<EngineRow>[] }) => {
    for (const v of viewableItems) {
      const row = v.item as EngineRow | undefined
      if (row?.kind === 'content' && v.isViewable) fbRef.current.impression(row.item, row.position)
    }
  }, [])

  const listPad = React.useMemo(() => ({ paddingBottom: bottomPad }), [bottomPad])

  if (r.loading && !r.items.length) return <SearchResultSkeletonList />

  if (r.error && !r.items.length) {
    if (isRateLimited(r.error)) {
      return (
        <Callout tone="warning" icon="hourglass" style={{ marginHorizontal: t.layout.screenPadding, marginTop: space.md }}>
          {s('error.search.rate_limited')}
        </Callout>
      )
    }
    return <ErrorState error={r.error} onRetry={() => void r.refresh()} />
  }

  if (r.failedClosed) {
    return <ErrorState error={new Error(s('search.hidden_for_safety'))} onRetry={() => void r.refresh()} />
  }

  const info = r.info
  const corrected = info?.query?.correctedFrom ? info.query : null

  const header = (
    <>
      {listHeader}
      {r.degraded ? (
        <Callout tone="neutral" icon="info" style={{ marginHorizontal: t.layout.screenPadding, marginTop: space.md }}>
          {s('search.degraded')}
        </Callout>
      ) : null}
      {corrected ? (
        <View style={[styles.corrected, { paddingHorizontal: t.layout.screenPadding }]}>
          <Text variant="subhead">{s('search.showing_for', { query: isolate(corrected.normalized) })}</Text>
          <Touchable
            onPress={() => onSearch(`"${corrected.correctedFrom}"`)}
            feedback="dim"
            accessibilityRole="link"
            accessibilityLabel={s('search.search_instead', { query: corrected.correctedFrom ?? '' })}
          >
            {/* Quoted = exact phrase: the engine never auto-corrects a phrase. */}
            <Text variant="subhead" tone="accent">{s('search.search_instead', { query: isolate(corrected.correctedFrom ?? '') })}</Text>
          </Touchable>
        </View>
      ) : null}
      {info?.supportCard ? <SupportCard card={info.supportCard} /> : null}
    </>
  )

  return (
    <FlashList
      key={tab}
      data={r.items}
      keyExtractor={keyOf}
      getItemType={kindOf}
      renderItem={renderItem}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      onScrollBeginDrag={Keyboard.dismiss}
      onEndReachedThreshold={0.6}
      onEndReached={r.loadMore}
      viewabilityConfig={VIEWABILITY}
      onViewableItemsChanged={onViewable}
      contentContainerStyle={listPad}
      refreshControl={<RefreshControl refreshing={r.refreshing} onRefresh={() => void r.refresh()} tintColor={t.colors.textMuted} colors={[t.colors.accent]} />}
      ListHeaderComponent={header}
      ItemSeparatorComponent={Sep}
      ListEmptyComponent={
        <View>
          <EmptyState icon="search" title={s('search.empty')} message="" />
          <RelatedChips tags={info?.relatedTags ?? []} searches={info?.relatedSearches ?? []} onTag={onTag} onSearch={onSearch} />
          {tab !== 'ALL' ? (
            <Touchable onPress={() => onJumpTab('ALL')} feedback="dim" style={styles.jump} accessibilityRole="button">
              <Text variant="callout" tone="accent">{s('search.tab.top')}</Text>
            </Touchable>
          ) : null}
        </View>
      }
      ListFooterComponent={
        r.items.length ? (
          <View>
            <ListFooter loading={r.loadingMore} error={null} onRetry={r.loadMore} done={!r.hasMore} doneLabel="End of results" />
            <RelatedChips tags={info?.relatedTags ?? []} searches={info?.relatedSearches ?? []} onTag={onTag} onSearch={onSearch} />
            {footerExtra}
          </View>
        ) : null
      }
    />
  )
}

const styles = StyleSheet.create({
  corrected: { paddingTop: space.md, paddingBottom: space.sm, gap: space.xs2 },
  jump: { alignSelf: 'center', paddingVertical: space.md },
})
